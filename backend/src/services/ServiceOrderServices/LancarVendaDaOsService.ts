import { Op } from "sequelize";
import ServiceOrder from "../../models/ServiceOrder";
import Ticket from "../../models/Ticket";
import TicketValueHistory from "../../models/TicketValueHistory";
import SetKanbanValueService from "../TicketServices/SetKanbanValueService";
import EmitTicketUpdate from "../TicketServices/EmitTicketUpdate";
import { cardNaColunaDeFechamento } from "../../helpers/colunaDoCard";
import { logger } from "../../utils/logger";

/** O status da O.S. que vira venda no card. */
export const STATUS_QUE_VIRA_VENDA = "concluido";

interface Request {
  serviceOrder: ServiceOrder;
  companyId: number;
  status: string;
  /** quem concluiu: é o vendedor da venda */
  userId?: number | null;
}

export type ResultadoDaVendaDaOs =
  | { lancada: true; ticketId: number; modo: "valor" | "nova_venda" }
  | { lancada: false; motivo: string };

/**
 * O.S. concluída vira venda no card do lead (2026-11-03, pedido do Fabio): o
 * total da O.S. é lançado como valor do negócio e o card vai para a coluna de
 * fechamento — é o que faz contar em Metas, Vendedores e Fechamentos.
 *
 * Passa pelo `SetKanbanValueService`, a implementação única de lançar valor:
 * histórico, comissão, troca de coluna (com linha do tempo e autor) e
 * automações "ao entrar" vêm de lá.
 *
 * ## Somar ou substituir
 *
 * - Card **sem valor**: o total vira o valor, e o card fecha.
 * - Card com valor **fora** da coluna de fechamento: aquele valor era
 *   orçamento (só a coluna de fechamento é venda). O total da O.S.
 *   SUBSTITUI e o card fecha — somar contaria o mesmo conserto duas vezes.
 * - Card com valor **na** coluna de fechamento: já houve uma venda. A O.S. é
 *   uma venda NOVA, somada ao total e contada na data de hoje.
 *
 * ## Guardas
 *
 * - Uma venda por O.S.: a linha do histórico guarda `serviceOrderId` com
 *   índice único. Concluir, reabrir e concluir de novo não lança outra.
 * - Total zero não lança (O.S. sem orçamento).
 * - Sem atendimento (O.S. do balcão sem contato) não há card: não lança.
 * - NUNCA lança: roda depois de a O.S. já ter mudado de status.
 */
const LancarVendaDaOsService = async ({
  serviceOrder,
  companyId,
  status,
  userId = null
}: Request): Promise<ResultadoDaVendaDaOs> => {
  try {
    if (status !== STATUS_QUE_VIRA_VENDA) {
      return { lancada: false, motivo: "status" };
    }

    const total = Math.round((Number(serviceOrder.totalValue) || 0) * 100) / 100;
    if (total <= 0) {
      return { lancada: false, motivo: "sem_valor" };
    }

    const jaLancada = await TicketValueHistory.count({
      where: { companyId, serviceOrderId: serviceOrder.id }
    });
    if (jaLancada > 0) {
      return { lancada: false, motivo: "ja_lancada" };
    }

    // O atendimento da O.S.; sem ele, o mais recente do contato (o card é
    // por atendimento, e o cliente que volta cai no mesmo).
    let ticket: Ticket | null = null;
    if (serviceOrder.ticketId) {
      ticket = await Ticket.findOne({
        where: { id: serviceOrder.ticketId, companyId }
      });
    }
    if (!ticket && serviceOrder.contactId) {
      ticket = await Ticket.findOne({
        where: { contactId: serviceOrder.contactId, companyId, isGroup: { [Op.not]: true } },
        order: [["updatedAt", "DESC"]]
      });
    }
    if (!ticket) {
      logger.info(
        `[os-venda] O.S. ${serviceOrder.id} concluída sem atendimento: nenhum card para lançar o valor`
      );
      return { lancada: false, motivo: "sem_atendimento" };
    }

    const anterior = Number(ticket.value) || 0;
    const jaEhVenda =
      anterior > 0 && (await cardNaColunaDeFechamento(ticket.id, companyId));

    await SetKanbanValueService({
      ticketId: ticket.id,
      companyId,
      value: total,
      novaVenda: jaEhVenda,
      forcarFechamento: !jaEhVenda,
      moverParaFechamento: true,
      // sempre com data: é o que garante a linha do histórico (a trava)
      valueDate: new Date().toISOString(),
      serviceOrderId: serviceOrder.id,
      actionUserId: userId
    });

    await EmitTicketUpdate(ticket.id, companyId);

    logger.info(
      `[os-venda] O.S. ${serviceOrder.id} concluída: R$ ${total} lançado no card ${ticket.id} (${jaEhVenda ? "nova venda" : "valor do negócio"})`
    );
    return { lancada: true, ticketId: ticket.id, modo: jaEhVenda ? "nova_venda" : "valor" };
  } catch (err) {
    logger.error(
      `[os-venda] falha ao lançar a O.S. ${serviceOrder?.id} como venda: ${err}`
    );
    return { lancada: false, motivo: "erro" };
  }
};

export default LancarVendaDaOsService;
