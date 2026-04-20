// ============================================================
// 📊 metrics.controller.ts — Rota REST de métricas
// ============================================================

import { Router } from 'express';
import db from '../database/connection.js';
import { logger } from '../utils/logger.js';

const router = Router();

router.get('/metrics', (_req, res) => {
  try {
    const q = (status: string) =>
      (db.prepare('SELECT COUNT(*) as total FROM mensagens WHERE status = ?').get(status) as any).total;

    res.json({
      disparados : q('enviado'),
      agendados  : q('agendado'),
      respondidos: q('respondido'),
      na_fila    : q('fila'),
    });
  } catch (error: any) {
    logger.erro('metrics.controller', error?.message ?? String(error));
    res.status(500).json({ error: 'Erro ao buscar métricas' });
  }
});

export default router;
