import { Op } from "sequelize";
import ServiceOrder from "../../models/ServiceOrder";
import Ticket from "../../models/Ticket";
import TicketValueHistory from "../../models/TicketValueHistory";
import SetKanbanValueService from "../TicketServices/SetKanbanValueService";
import EmitTicketUpdate from "../TicketServices/EmitTicketUpdate";
import { cardNaColunaDeFechamento } from "../../helpers/colunaDoCard";
import RegistrarComissaoDaVendaService from "../TicketServices/RegistrarComissaoDaVendaService";
import SincronizarCaixaDoCardService from "../FinancialServices/SincronizarCaixaDoCardService";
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

/**
 * O card da O.S.: o atendimento dela; sem ele, o mais recente do contato (o
 * card é por atendimento, e o cliente que volta cai no mesmo). A MESMA busca
 * para lançar a venda e para mover o card — com duas, o valor iria para um
 * card e a coluna para outro.
 */
export const cardDaOs = async (
  serviceOrder: Pick<ServiceOrder, "ticketId" | "contactId">,
  companyId: number
): Promise<Ticket | null> => {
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
  return ticket;
};

interface Request {
  serviceOrder: ServiceOrder;
  companyId: number;
  status: string;
  /** quem concluiu: é o vendedor da venda */
  userId?: number | null;
  /**
   * Falso quando a O.S. vai levar o card para "Serviço finalizado" logo depois
   * (`MoverCardDaOsConcluidaService`): o valor é lançado, mas quem escolhe a
   * coluna é a O.S. — e "Serviço finalizado" já conta como venda pela régua
   * comum, então a venda não se perde.
   */
  moverParaFechamento?: boolean;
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
  userId = null,
  moverParaFechamento = true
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

    const ticket = await cardDaOs(serviceOrder, companyId);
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
      moverParaFechamento,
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


const centavos = (v: number): number => Math.round(v * 100) / 100;

export type ResultadoDoAjusteDaOs =
  | { ajustada: true; ticketId: number; valor: number }
  | { ajustada: false; motivo: string };

/**
 * O total da O.S. JÁ CONCLUÍDA mudou (item a mais, desconto corrigido): o card
 * acompanha (2026-11-03, pedido do Fabio).
 *
 * - O.S. que já virou venda: o card passa a valer EXATAMENTE o total da O.S.
 *   mais as outras vendas do card (as vendas novas, e a primeira venda quando
 *   a O.S. entrou somada a ela). Valor mudado à mão no card é sobrescrito: a
 *   O.S. é a fonte. A linha do histórico da O.S. passa a valer o total novo.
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

    const total = centavos(Number(serviceOrder.totalValue) || 0);

    const ticket = await Ticket.findOne({ where: { id: linha.ticketId, companyId } });
    if (!ticket) {
      return { ajustada: false, motivo: "sem_atendimento" };
    }

    // As OUTRAS vendas novas do card (o cliente voltou), que não são esta O.S.
    const outras = (
      await TicketValueHistory.findAll({
        where: { companyId, ticketId: ticket.id, isAdditionalSale: true }
      })
    ).filter(h => h.id !== linha.id);
    const valorDa = (h: TicketValueHistory) =>
      (Number(h.value) || 0) - (Number(h.previousValue) || 0);
    const somaDasOutras = outras.reduce((acc, h) => acc + valorDa(h), 0);

    // O card fica EXATAMENTE com o total da O.S. mais as outras vendas — o
    // valor de fato, não uma conta de diferença sobre o que estiver lá.
    let valorDoCard: number;
    let valorDaLinha: number;
    if (linha.isAdditionalSale) {
      // A O.S. entrou somada a uma venda anterior: essa primeira venda é o
      // que o card tinha antes, menos as vendas novas lançadas antes da O.S.
      const antes = outras
        .filter(h => h.id < linha.id)
        .reduce((acc, h) => acc + valorDa(h), 0);
      const primeira = (Number(linha.previousValue) || 0) - antes;
      valorDoCard = primeira + somaDasOutras + total;
      valorDaLinha = (Number(linha.previousValue) || 0) + total;
    } else {
      // A O.S. é a primeira venda do card (substituiu o orçamento, se havia).
      valorDoCard = total + somaDasOutras;
      valorDaLinha = total;
    }
    valorDoCard = Math.max(centavos(valorDoCard), 0);
    valorDaLinha = centavos(valorDaLinha);

    if (valorDoCard === centavos(Number(ticket.value) || 0) && valorDaLinha === centavos(Number(linha.value) || 0)) {
      return { ajustada: false, motivo: "sem_mudanca" };
    }

    await sequelize.transaction(async transaction => {
      await ticket.update(
        { value: valorDoCard, ...(valorDoCard > 0 ? {} : { valueAt: null }) },
        { transaction }
      );
      await linha.update({ value: valorDaLinha }, { transaction });
    });

    // o valor da venda mudou: a comissão congelada acompanha (o % fica)
    await RegistrarComissaoDaVendaService({ ticketId: ticket.id, companyId, actionUserId: userId });
    // as outras vendas do card no Caixa acompanham o total novo
    await SincronizarCaixaDoCardService({ ticketId: ticket.id, companyId });
    await EmitTicketUpdate(ticket.id, companyId);

    logger.info(
      `[os-venda] total da O.S. ${serviceOrder.id} agora R$ ${total}: card ${ticket.id} passou a R$ ${valorDoCard}`
    );
    return { ajustada: true, ticketId: ticket.id, valor: valorDoCard };
  } catch (err) {
    logger.error(`[os-venda] falha ao ajustar o card da O.S. ${serviceOrder?.id}: ${err}`);
    return { ajustada: false, motivo: "erro" };
  }
};

export default LancarVendaDaOsService;
