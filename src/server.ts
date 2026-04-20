// ============================================================
// 🏗️  server.ts — Ponto de entrada: Express + Socket.io
// ============================================================

import express    from 'express';
import cors       from 'cors';
import http       from 'http';
import { Server } from 'socket.io';
import { fileURLToPath } from 'url';
import { dirname, join }  from 'path';

import { client, iniciarWhatsApp, resetarSessao } from './services/whatsapp.service.js';
import { processarFila }                          from './services/worker.js';
import { garantirTabelaChat }                     from './services/chat.service.js';

import { registrarChatController } from './controllers/chat.controller.js';
import { criarDisparoRouter }      from './controllers/disparo.controller.js';
import metricsRouter               from './controllers/metrics.controller.js';

import { logger } from './utils/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname  = dirname(__filename);
const flutterWeb = join(__dirname, '..', 'skay_painel', 'build', 'web');

const app = express();

app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.static(flutterWeb));

const server = http.createServer(app);

export const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'OPTIONS'],
    credentials: true,
  },
});

// ─────────────────────────────────────────────
// ROTAS REST
// ─────────────────────────────────────────────

app.use(metricsRouter);
app.use(criarDisparoRouter(io));

// ✅ Rota de reset que o Flutter chama
app.post('/resetar', async (_req, res) => {
  logger.sistema('Reset via HTTP recebido');
  await resetarSessao(io);
  res.json({ ok: true });
});

// Fallback Flutter
app.get('/{*splat}', (_req, res) => {
  res.sendFile(join(flutterWeb, 'index.html'));
});

// ─────────────────────────────────────────────
// WEBSOCKET
// ─────────────────────────────────────────────

io.on('connection', (socket) => {
  logger.socket('connection', socket.id);

  registrarChatController(io, socket);

  socket.on('resetar_conexao', async () => {
    logger.sistema('Comando resetar_conexao recebido');
    await resetarSessao(io);
  });

  socket.on('disconnect', () => {
    logger.socket('disconnect', socket.id);
  });
});

// ─────────────────────────────────────────────
// INICIALIZAÇÃO
// ─────────────────────────────────────────────

const PORT = 3000;

server.listen(PORT, '0.0.0.0', () => {
  logger.sistema(`SKAY MOTOR ONLINE`, { Porta: String(PORT) });

  garantirTabelaChat();
  iniciarWhatsApp(io);

  client.initialize().catch((err: any) =>
    logger.erro('client.initialize', String(err))
  );

  processarFila();
});
