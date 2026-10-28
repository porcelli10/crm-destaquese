import {
  AUTOR_SISTEMA,
  AutorDaMensagem,
  autorUsuario
} from "./autorDaMensagem";

/**
 * Quanto esperar, depois de o monitor achar o agendamento, para ele sair NA
 * HORA marcada (2026-10-28).
 *
 * O monitor roda a cada 5 s e pega o que vence nos PRÓXIMOS 5 minutos. Até
 * aqui o atraso era fixo em 40 s — o agendado para 17:30 saía por volta de
 * 17:25:40, quase cinco minutos ANTES. Com o agente agendando "o link às
 * 17:30 que você pediu", chegar às 17:25 é chegar antes de a pessoa estar com
 * os documentos.
 */
export const atrasoAteOHorario = (
  sendAt: Date | string,
  agora: Date = new Date()
): number => Math.max(0, new Date(sendAt).getTime() - agora.getTime());

/**
 * Quem assina o envio agendado.
 *
 * - Pela TELA (tem `userId`): o atendente que agendou — é dele a mensagem, e o
 *   agente de IA continua tratando como humano assumindo, como sempre.
 * - Pela API (`userId` nulo): `system`, como campanha e automação. O agente
 *   que agendou grava no histórico e NÃO se pausa — sem isso a própria
 *   mensagem que ele agendou o emudeceria quando o cliente respondesse.
 */
export const autorDoAgendamento = (
  userId?: number | null
): AutorDaMensagem => (userId ? autorUsuario(userId) : AUTOR_SISTEMA);
