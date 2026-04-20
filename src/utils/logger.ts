// ============================================================
// 🎨 LOGGER DE DOMÍNIO — Padronização visual do terminal
// Uso de escape ANSI puro (sem dependências extras)
// ============================================================

const RESET  = '\x1b[0m';
const BOLD   = '\x1b[1m';
const DIM    = '\x1b[2m';

// Cores de texto
const GREEN  = '\x1b[32m';
const YELLOW = '\x1b[33m';
const CYAN   = '\x1b[36m';
const RED    = '\x1b[31m';
const BLUE   = '\x1b[34m';
const MAGENTA= '\x1b[35m';
const WHITE  = '\x1b[37m';
const GRAY   = '\x1b[90m';

function agora(): string {
  return new Date().toLocaleTimeString('pt-BR', { hour12: false });
}

function linha(cor: string, icone: string, tag: string, campos: Record<string, string>) {
  const cabecalho = `${GRAY}[${agora()}]${RESET} ${cor}${BOLD}${icone} ${tag}${RESET}`;
  const detalhes = Object.entries(campos)
    .map(([k, v]) => `${DIM}${k}:${RESET} ${WHITE}${v}${RESET}`)
    .join(` ${GRAY}|${RESET} `);
  console.log(`${cabecalho} ${GRAY}|${RESET} ${detalhes}`);
}

export const logger = {

  // 📥 Mensagem recebida do cliente
  inbound(numero: string, texto: string) {
    linha(GREEN, '📥', '[INBOUND ]', {
      Cliente: numero,
      Status : 'Recebido',
      Msg    : texto.substring(0, 60) + (texto.length > 60 ? '…' : ''),
    });
  },

  // 📤 Mensagem enviada por nós (manual ou em massa)
  outbound(destino: string, texto: string) {
    linha(CYAN, '📤', '[OUTBOUND]', {
      Destino: destino,
      Status : 'Enviado',
      Msg    : texto.substring(0, 60) + (texto.length > 60 ? '…' : ''),
    });
  },

  // ⚠️ Tentativa com fallback de número
  fallback(original: string, corrigido: string) {
    linha(YELLOW, '🔁', '[FALLBACK]', {
      Original : original,
      Corrigido: corrigido,
    });
  },

  // ❌ Erro de envio
  erro(contexto: string, detalhe: string) {
    linha(RED, '❌', '[ERRO    ]', {
      Contexto: contexto,
      Detalhe : detalhe,
    });
  },

  // 🔌 Eventos de conexão/sessão
  conexao(msg: string) {
    linha(MAGENTA, '🔌', '[SESSÃO  ]', { Info: msg });
  },

  // ⚙️  Eventos do servidor / worker
  sistema(msg: string, extra?: Record<string, string>) {
    linha(BLUE, '⚙️ ', '[SISTEMA ]', { Info: msg, ...extra });
  },

  // 🟢 WebSocket
  socket(evento: string, socketId: string) {
    linha(GREEN, '🟢', '[SOCKET  ]', { Evento: evento, ID: socketId });
  },

  // 📊 Worker / fila
  worker(msg: string, extra?: Record<string, string>) {
    linha(YELLOW, '⚡', '[WORKER  ]', { Info: msg, ...extra });
  },
};
