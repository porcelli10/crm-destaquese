import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import User from "../../models/User";
import TicketEvent from "../../models/TicketEvent";

/*
 * Botão Aprovado / Recusado do painel de Orçamentos (2026-11-23).
 *
 * Grava um evento `quote_decision` na linha do tempo do atendimento — e SÓ
 * isso. Não move o card, não finaliza, não dispara automação nem conversão:
 * mover para "Fechado" mandaria avaliação ao cliente e contaria venda; e a
 * RaphaTech, que pediu o botão, nem tem coluna de perda. A marcação vale para
 * o painel (vence qualquer dedução) e aparece na conversa como marcador.
 *
 * `decisao: null` limpa: grava um evento com decisão nula, que o painel lê
 * como "volte para a dedução automática". Uma linha por marcação, nunca um
 * campo que se reescreve — dá para ver quem marcou e quando.
 */

export type DecisaoDoOrcamento = "aprovado" | "recusado" | null;

export const ehDecisaoValida = (v: any): v is DecisaoDoOrcamento =>
  v === null || v === "aprovado" || v === "recusado";

interface Entrada {
  ticketId: number;
  companyId: number;
  userId: number;
  decisao: DecisaoDoOrcamento;
}

const MarcarDecisaoDoOrcamentoService = async ({
  ticketId,
  companyId,
  userId,
  decisao
}: Entrada): Promise<{ ticketId: number; decisao: DecisaoDoOrcamento; marcadoPor: string | null; em: string }> => {
  if (!ehDecisaoValida(decisao)) {
    throw new AppError("Decisão inválida: use aprovado, recusado ou vazio para limpar.", 400);
  }
  // O companyId entra na BUSCA: um id solto não marca o orçamento de outra empresa.
  const ticket = await Ticket.findOne({ where: { id: ticketId, companyId }, attributes: ["id"] });
  if (!ticket) {
    throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }
  const user = await User.findOne({ where: { id: userId, companyId }, attributes: ["id", "name"] });

  // Grava direto (e não pelo registrador best-effort): aqui o evento É a ação,
  // e uma falha tem de chegar à tela em vez de sumir num log.
  const evento = await TicketEvent.create({
    ticketId,
    companyId,
    type: "quote_decision",
    userId: user ? user.id : null,
    payload: { decisao, userName: user?.name ?? null }
  } as any);

  return {
    ticketId,
    decisao,
    marcadoPor: user?.name ?? null,
    em: new Date(evento.createdAt || Date.now()).toISOString()
  };
};

export default MarcarDecisaoDoOrcamentoService;
