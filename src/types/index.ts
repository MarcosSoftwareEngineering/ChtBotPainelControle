// ============================================================
// 📦 CONTRATOS CENTRAIS — Tráfego entre backend e painel
// ============================================================

/** Direção da mensagem */
export type DirecaoMensagem = 'in' | 'out';

/** Status de uma mensagem individual */
export type StatusMensagem = 'enviado' | 'erro' | 'fila' | 'agendado' | 'respondido';

/** Mensagem individual de um chat */
export interface IMensagem {
  id?: number;
  numero: string;
  texto: string;
  isFromMe: boolean;        // true = enviada por nós | false = recebida do cliente
  direcao: DirecaoMensagem; // 'out' | 'in' — redundante mas explícito para o Flutter
  timestamp: string;        // ISO 8601
  status?: StatusMensagem;
}

/** Contato que alimenta o painel esquerdo (Inbox) */
export interface IContato {
  numero: string;
  ultimaMensagem: string;   // Trecho da última mensagem
  ultimaInteracao: string;  // ISO 8601
  naoLidas: number;         // Contador de mensagens não lidas
}

/** Payload do evento inbox.update (painel esquerdo) */
export interface IInboxUpdate {
  contatos: IContato[];
}

/** Payload do evento chat.message (painel direito — sala específica) */
export interface IChatMessage extends IMensagem {}

/** Payload emitido pelo Flutter ao entrar em uma conversa */
export interface IChatJoin {
  numero: string;
}

/** Payload de disparo em massa */
export interface IDisparoMassa {
  numerosBrutos: string;
  mensagemPadrao?: string;
}

/** Payload de métricas */
export interface IMetricas {
  disparados: number;
  agendados: number;
  respondidos: number;
  na_fila: number;
}

/** Item de fila de disparo */
export interface IFilaItem {
  id: number;
  telefone: string;
  conteudo: string;
  status: StatusMensagem;
}
