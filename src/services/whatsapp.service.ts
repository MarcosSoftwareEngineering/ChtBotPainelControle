// ============================================================
// 📱 whatsapp.service.ts — Inicialização do client e sessão
// ============================================================

import fs from 'fs';
import path from 'path';
import whatsapp from 'whatsapp-web.js';
const { Client, LocalAuth } = whatsapp;

import { logger } from '../utils/logger.js';
import {
  normalizarNumero,
  salvarMensagem,
  buscarInbox,
} from './chat.service.js';
import type { IMensagem } from '../types/index.js';

// ─────────────────────────────────────────────
// FACTORY DO CLIENT
// ─────────────────────────────────────────────

function criarClient() {
  return new Client({
    authStrategy: new LocalAuth({ dataPath: './sessao_whatsapp' }),
    puppeteer: {
      headless: true,
      executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    },
    webVersionCache: {
      type: 'remote',
      remotePath:
        'https://raw.githubusercontent.com/wppconnect-team/wa-version/main/html/2.2412.54.html',
    },
  });
}

export let client: any = criarClient();

// ─────────────────────────────────────────────
// HELPER — simula comportamento humano
// ─────────────────────────────────────────────

async function simularDigitacao(chatId: string, texto: string): Promise<void> {
  try {
    const chat = await client.getChatById(chatId);

    // Marca como visto
    await chat.sendSeen();

    // Tempo de digitação proporcional ao texto (mín 1s, máx 4s)
    const tempo = Math.min(Math.max(texto.length * 30, 1000), 4000);

    await chat.sendStateTyping();
    await new Promise(resolve => setTimeout(resolve, tempo));
    await chat.clearState();
  } catch (_) {
    // Se falhar a simulação, segue o envio normalmente
  }
}

// ─────────────────────────────────────────────
// INICIALIZAÇÃO
// ─────────────────────────────────────────────

export function iniciarWhatsApp(io: any): void {
  client.on('qr', (qr: string) => {
    logger.conexao('Gerando QR Code...');
    io.emit('qr_code', qr);
    io.emit('whatsapp_status', 'waiting_qr');
  });

  client.on('ready', async () => {
    logger.conexao('🚀 WhatsApp Conectado e Operacional!');
    io.emit('whatsapp_status', 'connected');

    try {
      logger.sistema('🔄 Puxando histórico recente do WhatsApp...');
      const chats = await client.getChats();
      const chatsRecentes = chats.slice(0, 15);

      for (const chat of chatsRecentes) {
        if (chat.isGroup || chat.id.server !== 'c.us') continue;

        const numero = normalizarNumero(chat.id._serialized);
        const mensagensAntigas = await chat.fetchMessages({ limit: 10 });

        for (const msg of mensagensAntigas) {
          if (msg.type === 'e2e_notification' || msg.type === 'call_log') continue;

          const isFromMe = msg.id.fromMe;
          const texto = msg.body || '[Mídia/Áudio/Documento]';

          const mensagem: IMensagem & { id_mensagem: string } = {
            id_mensagem: msg.id._serialized,
            numero,
            texto,
            isFromMe,
            direcao: isFromMe ? 'out' : 'in',
            timestamp: new Date(msg.timestamp * 1000).toISOString(),
          };

          salvarMensagem(mensagem);
        }
      }

      logger.sistema('✅ Histórico espelhado com sucesso!');
      io.emit('inbox.update', { contatos: buscarInbox() });
    } catch (error: any) {
      logger.erro('sincronizar_chats', error?.message ?? String(error));
    }
  });

  client.on('message', async (msg: any) => {
    logger.sistema(`🚨 ALERTA: ZAP RECEBEU ALGO DE -> ${msg.from}`);

    if (msg.isStatus || msg.from === 'status@broadcast') return;

    const numero = normalizarNumero(msg.from);
    const texto = msg.body || '[Mídia/Áudio]';

    logger.inbound(numero, texto);

    const mensagem: IMensagem & { id_mensagem: string } = {
      id_mensagem: msg.id._serialized,
      numero,
      texto,
      isFromMe: false,
      direcao: 'in',
      timestamp: new Date().toISOString(),
    };

    try {
      salvarMensagem(mensagem);
      logger.sistema('✅ Mensagem salva no SQLite com sucesso!');
      io.to(numero).emit('chat.message', mensagem);
      io.emit('inbox.update', { contatos: buscarInbox() });
    } catch (e) {
      logger.erro('Falha ao salvar/emitir', String(e));
    }
  });
}

// ─────────────────────────────────────────────
// ENVIO MANUAL
// ─────────────────────────────────────────────

export async function enviarMensagem(
  numero: string,
  texto: string,
  io?: any,
): Promise<void> {
  if (!client) throw new Error('Motor offline.');

  const numeroLimpo = numero.replace(/\D/g, '');

  // Monta candidatos com variações BR (com/sem 9)
  const candidatos: string[] = [numeroLimpo];
  if (numeroLimpo.startsWith('55') && numeroLimpo.length === 13) {
    candidatos.push(numeroLimpo.slice(0, 4) + numeroLimpo.slice(5));
  } else if (numeroLimpo.startsWith('55') && numeroLimpo.length === 12) {
    candidatos.push(numeroLimpo.slice(0, 4) + '9' + numeroLimpo.slice(4));
  }

  let chatId: string | null = null;

  // Tentativa 1: getNumberId
  for (const candidato of candidatos) {
    try {
      const resultado = await client.getNumberId(candidato);
      if (resultado) { chatId = resultado._serialized; break; }
    } catch (_) {}
  }

  // Tentativa 2: busca nos chats abertos (resolve problema do LID)
  if (!chatId) {
    try {
      const chats = await client.getChats();
      const encontrado = chats.find((c: any) =>
        !c.isGroup && candidatos.some(n => c.id._serialized.includes(n))
      );
      if (encontrado) chatId = encontrado.id._serialized;
    } catch (_) {}
  }

  if (!chatId) throw new Error(`Número ${numeroLimpo} não encontrado.`);

  // ✅ Simula digitação humana antes de enviar
  await simularDigitacao(chatId, texto);

  const resposta = await client.sendMessage(chatId, texto);
  logger.outbound(chatId, texto);

  const numeroNormalizado = normalizarNumero(chatId);
  const mensagem: IMensagem & { id_mensagem: string } = {
    id_mensagem: resposta.id._serialized,
    numero: numeroNormalizado,
    texto,
    isFromMe: true,
    direcao: 'out',
    timestamp: new Date().toISOString(),
  };

  salvarMensagem(mensagem);

  if (io) {
    io.to(numeroNormalizado).emit('chat.message', mensagem);
    io.emit('inbox.update', { contatos: buscarInbox() });
  }
}

// ─────────────────────────────────────────────
// RESET DE SESSÃO
// ─────────────────────────────────────────────

export async function resetarSessao(io: any): Promise<void> {
  logger.sistema('🚨 Botão de Pânico acionado — iniciando reset...');
  try {
    if (client) {
      await client.destroy();
      client = null;
      await new Promise(resolve => setTimeout(resolve, 3000));
    }

    const pastas = ['.wwebjs_cache', '.wwebjs_auth', 'sessao_whatsapp'];
    for (const pasta of pastas) {
      const caminho = path.join(process.cwd(), pasta);
      if (fs.existsSync(caminho)) {
        fs.rmSync(caminho, { recursive: true, force: true, maxRetries: 5 });
        logger.sistema(`Pasta removida: ${pasta}`);
      }
    }

    logger.sistema('✅ Limpeza concluída — reiniciando sessão...');
    io.emit('reset_concluido');

    client = criarClient();
    iniciarWhatsApp(io);
    client.initialize().catch((err: any) =>
      logger.erro('inicializar após reset', String(err))
    );
  } catch (error: any) {
    logger.erro('resetarSessao', error?.message ?? String(error));
  }
}