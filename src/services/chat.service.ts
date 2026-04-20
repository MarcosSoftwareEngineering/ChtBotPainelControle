// ============================================================
// 💬 chat.service.ts — Lógica de chat isolada
// Responsabilidades:
//   • Normalizar números (9º dígito)
//   • Resolver ID correto para envio
//   • Persistir mensagens no SQLite (sem duplicatas)
//   • Consultar histórico e inbox
//   • NÃO sabe nada de Socket.io ou WhatsApp client
// ============================================================

import db from '../database/connection.js';
import { logger } from '../utils/logger.js';
import type { IMensagem, IContato } from '../types/index.js';

// ─────────────────────────────────────────────
// NORMALIZAÇÃO
// ─────────────────────────────────────────────

/** Garante o 9º dígito para números BR de 11 dígitos (celular) */
export function normalizarNumero(idChat: string): string {
  let numero = idChat.split('@')[0];

  if (numero.startsWith('55') && numero.length === 12) {
    numero = numero.substring(0, 4) + '9' + numero.substring(4);
  }

  return numero;
}

/**
 * Resolve o ID correto para envio, tentando com/sem 9º dígito.
 * Trata números que chegam com DDI 55 embutido ou não.
 */
export function resolverIdEnvio(numeroLimpo: string): string[] {
  const candidatos: string[] = [];
  const numero = numeroLimpo.replace(/\D/g, '');
  const base = numero.startsWith('55') ? numero.substring(2) : numero;
  const com55 = `55${base}`;

  if (com55.length === 13) {
    candidatos.push(`${com55}@c.us`);
    const sem9 = com55.substring(0, 4) + com55.substring(5);
    candidatos.push(`${sem9}@c.us`);
  } else if (com55.length === 12) {
    const com9 = com55.substring(0, 4) + '9' + com55.substring(4);
    candidatos.push(`${com9}@c.us`);
    candidatos.push(`${com55}@c.us`);
  } else {
    candidatos.push(`${numero}@c.us`);
  }

  return candidatos;
}

// ─────────────────────────────────────────────
// PERSISTÊNCIA
// ─────────────────────────────────────────────

/** Salva uma mensagem (in ou out) no banco, blindado contra duplicatas */
export function salvarMensagem(msg: IMensagem & { id_mensagem: string }): void {
  try {
    db.prepare(`
      INSERT OR IGNORE INTO chat_mensagens 
      (id_mensagem, numero, texto, is_from_me, timestamp, lida)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      msg.id_mensagem,
      msg.numero,
      msg.texto,
      msg.isFromMe ? 1 : 0,
      msg.timestamp,
      msg.isFromMe ? 1 : 0
    );
  } catch (err: any) {
    logger.erro('chat.service:salvarMensagem', err?.message ?? String(err));
  }
}

// ─────────────────────────────────────────────
// CONSULTAS
// ─────────────────────────────────────────────

/** Retorna as últimas `limite` mensagens de um número específico */
export function buscarHistorico(numero: string, limite = 50): IMensagem[] {
  const rows = db.prepare(`
    SELECT numero, texto, is_from_me AS isFromMe, timestamp
    FROM chat_mensagens
    WHERE numero = ?
    ORDER BY timestamp DESC
    LIMIT ?
  `).all(numero, limite) as any[];

  // 🚀 CORREÇÃO SÊNIOR: Forçamos o tipo IMensagem na saída do map antes do reverse
  const mensagens: IMensagem[] = rows.map(r => ({
    numero: r.numero,
    texto: r.texto,
    isFromMe: r.isFromMe === 1,
    direcao: r.isFromMe === 1 ? 'out' : 'in',
    timestamp: r.timestamp,
  }));

  return mensagens.reverse();
}

/** Retorna a lista de contatos para o painel esquerdo (Inbox) */
export function buscarInbox(): IContato[] {
  const query = `
    SELECT 
      cm.numero, 
      cm.texto AS ultimaMensagem, 
      cm.timestamp AS ultimaInteracao,
      COALESCE(nl.nao_lidas, 0) AS naoLidas
    FROM chat_mensagens cm
    INNER JOIN (
      SELECT numero, MAX(id) AS max_id 
      FROM chat_mensagens GROUP BY numero
    ) latest ON cm.id = latest.max_id
    LEFT JOIN (
      SELECT numero, COUNT(*) AS nao_lidas 
      FROM chat_mensagens 
      WHERE is_from_me = 0 AND lida = 0 
      GROUP BY numero
    ) nl ON cm.numero = nl.numero
    ORDER BY cm.timestamp DESC
  `;

  return db.prepare(query).all() as IContato[];
}

/** Marca todas as mensagens de um número como lidas */
export function marcarComoLidas(numero: string): void {
  db.prepare(`
    UPDATE chat_mensagens SET lida = 1
    WHERE numero = ? AND is_from_me = 0 AND lida = 0
  `).run(numero);
}

// ─────────────────────────────────────────────
// MIGRAÇÃO SEGURA DA TABELA
// ─────────────────────────────────────────────

/** Cria a tabela de mensagens de chat caso ainda não exista */
export function garantirTabelaChat(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_mensagens (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      id_mensagem TEXT UNIQUE NOT NULL,
      numero      TEXT    NOT NULL,
      texto       TEXT    NOT NULL,
      is_from_me  INTEGER NOT NULL DEFAULT 0,
      lida        INTEGER NOT NULL DEFAULT 0,
      timestamp   TEXT    NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_numero    ON chat_mensagens(numero);
    CREATE INDEX IF NOT EXISTS idx_chat_timestamp ON chat_mensagens(timestamp);
  `);
  logger.sistema('Tabela chat_mensagens OK');
}
