// ============================================================
// 🎮 chat.controller.ts — Eventos WebSocket do chat
// ============================================================

import type { Server, Socket } from 'socket.io';
import { logger } from '../utils/logger.js';
import { enviarMensagem } from '../services/whatsapp.service.js';
import {
  buscarHistorico,
  buscarInbox,
  marcarComoLidas,
} from '../services/chat.service.js';
import type { IChatJoin } from '../types/index.js';

export function registrarChatController(io: Server, socket: Socket): void {

  // ── 0. Inicialização do Inbox (Comunicação com Flutter) ───
  socket.on('inbox.solicitar', () => {
    logger.socket('inbox.solicitar', `Enviando inbox para ${socket.id}`);
    const contatos = buscarInbox();
    socket.emit('inbox.update', { contatos });
  });

  // ── 1. Entrar numa sala de conversa ──────────────────────
  socket.on('chat.join', async (dados: IChatJoin) => {
    const { numero } = dados;
    if (!numero) return;

    const salasAtuais = Array.from(socket.rooms).filter(r => r !== socket.id);
    for (const sala of salasAtuais) socket.leave(sala);

    socket.join(numero);
    logger.socket('chat.join', `${socket.id} → sala ${numero}`);

    marcarComoLidas(numero);
    const historico = buscarHistorico(numero, 50);
    socket.emit('chat.historico', { numero, mensagens: historico });
    
    // Atualiza o inbox para zerar a bolinha de "não lidas" visualmente para todos
    io.emit('inbox.update', { contatos: buscarInbox() });
  });

  // ── 2. Enviar mensagem pelo painel ────────────────────────
  // io é passado para que enviarMensagem persista e emita em tempo real
  const handleEnviarMensagem = async (dados: { telefone: string; mensagem: string }) => {
    const { telefone, mensagem } = dados;
    if (!telefone || !mensagem) return;

    try {
      await enviarMensagem(telefone, mensagem, io);
      socket.emit('chat.enviado_ok', { telefone, mensagem });
    } catch (error: any) {
      logger.erro('chat.controller:chat.enviar', error?.message ?? String(error));
      socket.emit('chat.erro_envio', {
        telefone,
        erro: error?.message ?? 'Falha ao enviar mensagem',
      });
    }
  };

  socket.on('chat.enviar', handleEnviarMensagem);
  socket.on('enviar_resposta_chat', handleEnviarMensagem); // Mantido por compatibilidade

  // ── 3. Sair da sala ───────────────────────────────────────
  socket.on('chat.leave', (dados: IChatJoin) => {
    if (dados?.numero) {
      socket.leave(dados.numero);
      logger.socket('chat.leave', `${socket.id} saiu da sala ${dados.numero}`);
    }
  });
}