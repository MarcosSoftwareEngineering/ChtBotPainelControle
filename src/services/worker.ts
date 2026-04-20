import db from '../database/connection.js';
import { client } from './whatsapp.service.js';
import { io } from '../server.js';
import { salvarMensagem, buscarInbox, normalizarNumero } from './chat.service.js';

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// ─────────────────────────────────────────────
// CONFIGURAÇÃO ANTI-BAN
// ─────────────────────────────────────────────
const ANTI_BAN = {
  limitesPorHora:    100,
  limitesPorDia:     500,
  maxErrosSeguidos:    5,
  cooldownErros: 10 * 60 * 1000,
  delayMin:        8_000,
  delayMax:       20_000,
  delayAposLote:  60_000,
  tamanhLote:         10,
};

// ─────────────────────────────────────────────
// ESTADO EM MEMÓRIA
// ─────────────────────────────────────────────
let enviosNaHora  = 0;
let enviosNoDia   = 0;
let errosSeguidos = 0;
let enviosNoLote  = 0;
let resetHora     = Date.now() + 3_600_000;
let resetDia      = Date.now() + 86_400_000;

const blacklist = new Set<string>();

// ─────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────
function resetarContadoresSeNecessario() {
  const agora = Date.now();
  if (agora >= resetHora) {
    enviosNaHora = 0;
    resetHora = agora + 3_600_000;
    console.log('[WORKER] 🔄 Contador por hora resetado.');
  }
  if (agora >= resetDia) {
    enviosNoDia = 0;
    resetDia = agora + 86_400_000;
    console.log('[WORKER] 🔄 Contador diário resetado.');
  }
}

function delayAleatorio(): number {
  return Math.floor(Math.random() * (ANTI_BAN.delayMax - ANTI_BAN.delayMin + 1)) + ANTI_BAN.delayMin;
}

function logStatus() {
  console.log(
    `[WORKER] 📊 Status → Hora: ${enviosNaHora}/${ANTI_BAN.limitesPorHora} | ` +
    `Dia: ${enviosNoDia}/${ANTI_BAN.limitesPorDia} | ` +
    `Erros seguidos: ${errosSeguidos} | ` +
    `Blacklist: ${blacklist.size} números`
  );
}

// ─────────────────────────────────────────────
// WORKER PRINCIPAL
// ─────────────────────────────────────────────
export async function processarFila() {
  console.log('[WORKER] 🚀 Motor de envios iniciado com proteção anti-ban completa.');

  while (true) {
    resetarContadoresSeNecessario();

    // ── 1. Verifica conexão ──────────────────
    try {
      const state = await client.getState().catch(() => null);
      if (state !== 'CONNECTED') {
        const aguardo = (state === null || state === 'OPENING') ? 15_000 : 5_000;
        console.log(`[WORKER] ⏳ WhatsApp não conectado (estado: ${state ?? 'desconhecido'}). Aguardando ${aguardo / 1000}s...`);
        await sleep(aguardo);
        continue;
      }
    } catch {
      await sleep(10_000);
      continue;
    }

    // ── 2. Verifica limites ──────────────────
    if (enviosNaHora >= ANTI_BAN.limitesPorHora) {
      const espera = resetHora - Date.now();
      console.log(`[WORKER] ⛔ Limite por hora atingido. Pausando ${Math.ceil(espera / 60000)}min...`);
      await sleep(espera);
      continue;
    }

    if (enviosNoDia >= ANTI_BAN.limitesPorDia) {
      const espera = resetDia - Date.now();
      console.log(`[WORKER] ⛔ Limite diário atingido. Pausando ${Math.ceil(espera / 3600000)}h...`);
      await sleep(espera);
      continue;
    }

    // ── 3. Busca próxima mensagem ────────────
    const mensagem = db
      .prepare(`
        SELECT * FROM mensagens
        WHERE status = 'fila'
          AND telefone NOT IN (SELECT numero FROM blacklist_numeros)
        ORDER BY id ASC LIMIT 1
      `)
      .get() as any;

    if (!mensagem) {
      await sleep(5_000);
      continue;
    }

    const numeroCru = mensagem.telefone.replace(/\D/g, '');

    // ── 4. Verifica blacklist em memória ─────
    if (blacklist.has(numeroCru)) {
      console.log(`[WORKER] 🚫 Número na blacklist, pulando: ${numeroCru}`);
      db.prepare("UPDATE mensagens SET status = 'blacklist' WHERE id = ?").run(mensagem.id);
      continue;
    }

    // ── 5. Valida número no WhatsApp ─────────
    try {
      const numeroValidado = await client.getNumberId(numeroCru);

      if (!numeroValidado) {
        console.log(`[WORKER] ⚠️ Número sem WhatsApp: ${numeroCru} — adicionando à blacklist.`);
        blacklist.add(numeroCru);
        db.prepare(`
          INSERT OR IGNORE INTO blacklist_numeros (numero, motivo, criado_em)
          VALUES (?, 'sem_whatsapp', datetime('now'))
        `).run(numeroCru);
        db.prepare("UPDATE mensagens SET status = 'erro_numero' WHERE id = ?").run(mensagem.id);
        if (io) io.emit('metrics_update');
        continue;
      }

      // ── 6. Envia ────────────────────────────
      const chatId = numeroValidado._serialized;
      console.log(`[WORKER] 📤 Disparando para: ${chatId}`);
      const resposta = await client.sendMessage(chatId, mensagem.conteudo);

      db.prepare("UPDATE mensagens SET status = 'enviado' WHERE id = ?").run(mensagem.id);

      enviosNaHora++;
      enviosNoDia++;
      enviosNoLote++;
      errosSeguidos = 0;

      // ✅ Salva no chat_mensagens para aparecer no painel
      const numeroNormalizado = normalizarNumero(chatId);
      const msgChat = {
        id_mensagem: resposta.id._serialized,
        numero: numeroNormalizado,
        texto: mensagem.conteudo,
        isFromMe: true,
        direcao: 'out' as const,
        timestamp: new Date().toISOString(),
      };
      salvarMensagem(msgChat);

      // ✅ Emite para o painel em tempo real
      if (io) {
        io.to(numeroNormalizado).emit('chat.message', msgChat);
        io.emit('inbox.update', { contatos: buscarInbox() });
        io.emit('metrics_update');
      }

      logStatus();

      // ── 7. Pausa longa a cada lote ──────────
      if (enviosNoLote >= ANTI_BAN.tamanhLote) {
        enviosNoLote = 0;
        console.log(`[WORKER] 😴 Lote de ${ANTI_BAN.tamanhLote} enviado. Pausa de 1min anti-ban...`);
        await sleep(ANTI_BAN.delayAposLote);
      } else {
        const delay = delayAleatorio();
        console.log(`[WORKER] ✅ Enviado! Próximo em ${Math.round(delay / 1000)}s...`);
        await sleep(delay);
      }

    } catch (error: any) {
      errosSeguidos++;
      console.error(`[WORKER] ❌ Erro ao processar ${numeroCru}: ${error?.message}`);
      db.prepare("UPDATE mensagens SET status = 'erro' WHERE id = ?").run(mensagem.id);
      if (io) io.emit('metrics_update');

      if (errosSeguidos >= ANTI_BAN.maxErrosSeguidos) {
        console.log(`[WORKER] 🚨 ${errosSeguidos} erros seguidos! Cooldown de 10min...`);
        errosSeguidos = 0;
        await sleep(ANTI_BAN.cooldownErros);
      } else {
        await sleep(5_000);
      }
    }
  }
}
