/**
 * Aviso de conversa sem resposta (2026-12-03, pedido do Fabio).
 *
 * Cliente falou por último, a conversa NÃO está com o agente de IA e ninguém
 * respondeu há X minutos → contador vermelho na barra superior do painel e
 * som, que repete enquanto houver conversa na lista. Por empresa, nasce
 * DESLIGADO.
 *
 * "Não está com o agente" é o que o CRM sabe dizer:
 * - atendimento aceito (`open`): aceitar pausa o agente;
 * - na aba Suporte (`pending` + etiqueta Suporte): o agente desistiu;
 * - etiqueta "IA Pausada" / "IA Desligada", ou coluna que mantém o agente pausado;
 * - empresa sem agente nenhum (sem webhook de automação): toda conversa da fila.
 *
 * Quem recebe (decisão do Fabio): atendimento com dono avisa só o dono; sem
 * dono avisa todos os usuários da empresa.
 */
export const CHAVE_AVISO_SEM_RESPOSTA = "avisoSemResposta";
export const CHAVE_AVISO_SEM_RESPOSTA_MINUTOS = "avisoSemRespostaMinutos";
export const CHAVE_AVISO_SEM_RESPOSTA_REPETIR = "avisoSemRespostaRepetir";

export const MINUTOS_PADRAO = 5;
export const MINUTOS_TETO = 240;
export const REPETIR_PADRAO = 5;
export const REPETIR_TETO = 60;

/**
 * Espera mais antiga que entra na lista. Depois de 24 h a janela da Meta
 * fechou (nem dá para responder texto livre) e a conversa está mais para
 * abandonada do que para pendente: sem o corte, ligar o aviso numa empresa
 * com centenas de conversas paradas tocaria o som para sempre.
 */
export const JANELA_HORAS = 24;

/** Puro: ligado só com "enabled" dito com todas as letras. */
export const avisoLigado = (valor: string | null | undefined): boolean =>
  String(valor ?? "").trim() === "enabled";

const inteiroEntre = (
  valor: string | null | undefined,
  padrao: number,
  min: number,
  max: number
): number => {
  if (valor === null || valor === undefined || String(valor).trim() === "") return padrao;
  const n = Number(String(valor).trim());
  if (!Number.isInteger(n) || n < min || n > max) return padrao;
  return n;
};

/** Puro: minutos de espera até a conversa entrar na lista (1–240, padrão 5). */
export const minutosDoAviso = (valor: string | null | undefined): number =>
  inteiroEntre(valor, MINUTOS_PADRAO, 1, MINUTOS_TETO);

/** Puro: de quantos em quantos minutos o som repete (0 = não repete, até 60; padrão 5). */
export const repetirDoAviso = (valor: string | null | undefined): number =>
  inteiroEntre(valor, REPETIR_PADRAO, 0, REPETIR_TETO);

export type MotivoSemResposta = "equipe" | "suporte" | "ia_pausada" | "sem_agente";

export interface SinaisDaConversa {
  status: string;
  suporte: boolean;
  iaPausada: boolean;
  empresaSemAgente: boolean;
}

/**
 * Puro: por que a conversa não está com o agente — ou `null`, se está (aí não
 * entra no aviso: quem responde é o agente). A ordem é a do que a tela escreve.
 */
export const motivoSemResposta = (s: SinaisDaConversa): MotivoSemResposta | null => {
  if (s.status === "open") return "equipe";
  if (s.status !== "pending") return null;
  if (s.suporte) return "suporte";
  if (s.iaPausada) return "ia_pausada";
  if (s.empresaSemAgente) return "sem_agente";
  return null;
};

/** Puro: este usuário recebe o aviso desta conversa? Dono = só ele; sem dono = todos. */
export const usuarioRecebe = (donoId: number | null | undefined, userId: number): boolean =>
  !donoId || Number(donoId) === Number(userId);
