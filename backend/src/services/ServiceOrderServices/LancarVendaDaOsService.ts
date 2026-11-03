import { Op } from "sequelize";
import ServiceOrder from "../../models/ServiceOrder";
import Ticket from "../../models/Ticket";
import TicketValueHistory from "../../models/TicketValueHistory";
import SetKanbanValueService from "../TicketServices/SetKanbanValueService";
import EmitTicketUpdate from "../TicketServices/EmitTicketUpdate";
import { cardNaColunaDeFechamento } from "../../helpers/colunaDoCard";
import RegistrarComissaoDaVendaService from "../TicketServices/RegistrarComissaoDaVendaService";
import sequelize from "../../database";
import { logger } from "../../utils/logger";

/** O status da O.S. que vira venda no card. */
export const STATUS_QUE_VIRA_VENDA = "concluido";

/**
 * O deploy desta regra. O.S. concluída antes dele nunca virou venda, e editar
 * uma delas não a lança agora — isso mexeria em meses passados sem ninguém
 * pedir (decisão em aberto com o Fabio).
 */
export const VENDA_DA_OS_DESDE = new Date("2026-11-03T13:30:00Z");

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


export type ResultadoDoAjusteDaOs =
  | { ajustada: true; ticketId: number; diferenca: number }
  | { ajustada: false; motivo: string };

/**
 * O total da O.S. JÁ CONCLUÍDA mudou (item a mais, desconto corrigido): o card
 * acompanha (2026-11-03, pedido do Fabio).
 *
 * - O.S. que já virou venda: o card recebe a DIFERENÇA, e a linha do histórico
 *   da O.S. passa a valer o total novo. Pela diferença, e não substituindo o
 *   valor do card, porque o card pode ter outras vendas além desta O.S.
 * - O.S. concluída que ainda não virou venda porque o total era zero: é
 *   lançada agora, pelo mesmo caminho da conclusão. Concluída ANTES desta
 *   regra existir (`VENDA_DA_OS_DESDE`) não é lançada.
 *
 * O total novo da linha mantém os relatórios certos sem tocar neles: venda
 * nova vale `value - previousValue`, e a primeira venda vale o total do card
 * menos as novas. Nunca lança.
 */
export const AjustarVendaDaOsService = async ({
  serviceOrder,
  companyId,
  userId = null
}: {
  serviceOrder: ServiceOrder;
  companyId: number;
  userId?: number | null;
}): Promise<ResultadoDoAjusteDaOs | ResultadoDaVendaDaOs> => {
  try {
    if (serviceOrder.status !== STATUS_QUE_VIRA_VENDA) {
      return { ajustada: false, motivo: "status" };
    }

    const linha = await TicketValueHistory.findOne({
      where: { companyId, serviceOrderId: serviceOrder.id }
    });
    if (!linha) {
      const concluidaEm = serviceOrder.closedAt ? new Date(serviceOrder.closedAt) : null;
      if (!concluidaEm || concluidaEm < VENDA_DA_OS_DESDE) {
        return { ajustada: false, motivo: "concluida_antes_da_regra" };
      }
      return LancarVendaDaOsService({
        serviceOrder,
        companyId,
        status: STATUS_QUE_VIRA_VENDA,
        userId
      });
    }

    const total = Math.round((Number(serviceOrder.totalValue) || 0) * 100) / 100;
    const lancado =
      Math.round(((Number(linha.value) || 0) - (Number(linha.previousValue) || 0)) * 100) / 100;
    const diferenca = Math.round((total - lancado) * 100) / 100;
    if (diferenca === 0) {
      return { ajustada: false, motivo: "sem_diferenca" };
    }

    const ticket = await Ticket.findOne({ where: { id: linha.ticketId, companyId } });
    if (!ticket) {
      return { ajustada: false, motivo: "sem_atendimento" };
    }

    const novoTotal = Math.max(
      Math.round(((Number(ticket.value) || 0) + diferenca) * 100) / 100,
      0
    );
    await sequelize.transaction(async transaction => {
      await ticket.update(
        { value: novoTotal, ...(novoTotal > 0 ? {} : { valueAt: null }) },
        { transaction }
      );
      await linha.update(
        { value: Math.round(((Number(linha.previousValue) || 0) + total) * 100) / 100 },
        { transaction }
      );
    });

    // o valor da venda mudou: a comissão congelada acompanha (o % fica)
    await RegistrarComissaoDaVendaService({ ticketId: ticket.id, companyId, actionUserId: userId });
    await EmitTicketUpdate(ticket.id, companyId);

    logger.info(
      `[os-venda] total da O.S. ${serviceOrder.id} mudou de R$ ${lancado} para R$ ${total}: card ${ticket.id} ajustado em R$ ${diferenca}`
    );
    return { ajustada: true, ticketId: ticket.id, diferenca };
  } catch (err) {
    logger.error(`[os-venda] falha ao ajustar o card da O.S. ${serviceOrder?.id}: ${err}`);
    return { ajustada: false, motivo: "erro" };
  }
};

export default LancarVendaDaOsService;
