import AppError from "../../errors/AppError";
import sequelize from "../../database";
import Ticket from "../../models/Ticket";
import TicketValueHistory from "../../models/TicketValueHistory";
import FinancialEntry from "../../models/FinancialEntry";
import SincronizarCaixaDoCardService from "../FinancialServices/SincronizarCaixaDoCardService";
import RegistrarComissaoDaVendaService from "./RegistrarComissaoDaVendaService";
import { logger } from "../../utils/logger";

interface Request {
  ticketId: number | string;
  companyId: number;
  historyId: number | string;
  actionUserId: number | null;
  /** admin desfaz qualquer venda; os outros, só a que eles lançaram */
  ehAdmin: boolean;
}

/**
 * Desfaz uma "Nova venda" lançada no card por engano (2026-12-03, pedido do
 * Fabio). Antes não havia como: "Corrigir o valor" trocava só o total, e a
 * linha da venda nova continuava contando nos relatórios e no Caixa — corrigir
 * R$ 1.598 para R$ 799 zerava a PRIMEIRA venda e mantinha a repetida.
 *
 * Apaga a linha do histórico, tira o valor dela do total do card, apaga a
 * receita dela no Caixa e refaz a comissão. A conversão já enviada à Meta não
 * volta (a Meta não aceita estorno de evento).
 *
 * Só venda nova lançada à mão: a primeira venda se corrige pelo "Corrigir", e
 * a que veio de O.S. sai pela O.S.
 */
const DesfazerVendaNovaService = async ({
  ticketId,
  companyId,
  historyId,
  actionUserId,
  ehAdmin
}: Request): Promise<{ ticket: Ticket; valorDesfeito: number }> => {
  const ticket = await Ticket.findOne({ where: { id: ticketId, companyId } });
  if (!ticket) throw new AppError("ERR_NO_TICKET_FOUND", 404);

  const linha = await TicketValueHistory.findOne({
    where: { id: historyId, ticketId: ticket.id, companyId }
  });
  if (!linha) throw new AppError("Venda não encontrada neste card.", 404);
  if (!linha.isAdditionalSale) {
    throw new AppError("Só a venda nova pode ser desfeita. Para a primeira, use \"Corrigir o valor já lançado\".", 400);
  }
  if (linha.serviceOrderId) {
    throw new AppError("Esta venda veio de uma O.S.; desfaça pela O.S.", 400);
  }
  if (!ehAdmin && Number(linha.userId) !== Number(actionUserId)) {
    throw new AppError("Só quem lançou esta venda ou um administrador pode desfazê-la.", 403);
  }

  const valorDesfeito =
    Math.round(((Number(linha.value) || 0) - (Number(linha.previousValue) || 0)) * 100) / 100;
  const total = Number(ticket.value) || 0;
  const novo = Math.max(0, Math.round((total - valorDesfeito) * 100) / 100);

  await sequelize.transaction(async transaction => {
    // A receita antes da linha: a FK é SET NULL, e a receita órfã (sem
    // saleHistoryId) passaria a valer como a PRIMEIRA venda do card.
    await FinancialEntry.destroy({
      where: { companyId, ticketId: ticket.id, saleHistoryId: linha.id },
      transaction
    });
    await linha.destroy({ transaction });
    await ticket.update({ value: novo, valueAt: novo > 0 ? ticket.valueAt : null }, { transaction });
  });

  logger.info(
    `[kanban] venda nova desfeita: card ${ticket.id} (empresa ${companyId}), linha ${linha.id}, ` +
      `R$ ${valorDesfeito} por usuário ${actionUserId}; total ${total} → ${novo}`
  );

  await RegistrarComissaoDaVendaService({ ticketId: ticket.id, companyId, actionUserId });
  await SincronizarCaixaDoCardService({ ticketId: ticket.id, companyId });

  return { ticket, valorDesfeito };
};

export default DesfazerVendaNovaService;
