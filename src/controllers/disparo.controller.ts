// ============================================================
// 🚀 disparo.controller.ts — Rotas REST de disparo em massa
// Responsabilidades:
//   • Receber e validar payload de /disparo-massa
//   • Processar spintax e sanitização
//   • Inserir na fila do SQLite
//   • NÃO contém lógica de chat
// ============================================================

import type { Request, Response, Router as ExpressRouter } from 'express';
import { Router } from 'express';
import type { Server } from 'socket.io';
import db from '../database/connection.js';
import { parseEntradaMassiva } from '../services/sanitizer.js';
import { processarSpintax }    from '../services/spintax.js';
import { logger }              from '../utils/logger.js';

export function criarDisparoRouter(io: Server): ExpressRouter {
  const router = Router();

  // POST /disparo-massa
  router.post('/disparo-massa', (req: Request, res: Response) => {
    try {
      const { numerosBrutos, mensagemPadrao } = req.body as {
        numerosBrutos: string;
        mensagemPadrao?: string;
      };

      const filaProcessada = parseEntradaMassiva(numerosBrutos, mensagemPadrao ?? '');

      if (filaProcessada.length === 0) {
        return res.status(400).json({ message: 'Lista vazia ou inválida.' });
      }

      const insert = db.prepare(
        'INSERT INTO mensagens (telefone, conteudo, status) VALUES (?, ?, ?)'
      );

      const insertMany = db.transaction((itens: any[]) => {
        for (const item of itens) {
          let msg = item.mensagem || mensagemPadrao || '';
          if (msg) msg = processarSpintax(msg);
          insert.run(item.telefone, msg, 'fila');
        }
      });

      insertMany(filaProcessada);

      logger.worker(`${filaProcessada.length} mensagens inseridas na fila`);
      io.emit('metrics_update');

      return res.json({
        message: `${filaProcessada.length} disparos adicionados à fila!`,
        total  : filaProcessada.length,
      });

    } catch (error: any) {
      logger.erro('disparo.controller:disparo-massa', error?.message ?? String(error));
      return res.status(500).json({ message: 'Erro interno ao salvar na fila.' });
    }
  });

  return router;
}
