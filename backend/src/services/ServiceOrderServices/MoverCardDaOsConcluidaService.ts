import Tag from "../../models/Tag";
import ServiceOrder from "../../models/ServiceOrder";
import {
  cardFicaEmFechado,
  escolherColunaDeServicoFinalizado
} from "../../helpers/colunaDeServicoFinalizado";
import { colunaAtualDoCard } from "../../helpers/colunaDoCard";
import { getClosedTagId } from "../../helpers/KanbanClosedColumn";
import { pipelineDoTicket } from "../PipelineServices/ResolverPipelineService";
import SetTicketKanbanColumnService from "../TicketServices/SetTicketKanbanColumnService";
import { cardDaOs, STATUS_QUE_VIRA_VENDA } from "./LancarVendaDaOsService";
import { logger } from "../../utils/logger";

export interface PlanoDoCard {
  ticketId: number;
  tagId: number;
  tagName: string;
}

/**
 * Para onde a O.S. concluída leva o card: a coluna "Serviço finalizado" do
 * funil DO CARD (2026-11-23, pedido do Fabio).
 *
 * Medido antes: no Erik World Tech, 73 O.S. concluídas em 30 dias e ZERO cards
 * em "Serviço finalizado" — a O.S. não movia nada, e o funil não refletia o
 * balcão.
 *
 * O card vai SEMPRE (decisão do Fabio, 2026-11-23), venha de onde vier —
 * menos de "Fechado", que é o passo seguinte e fica (`cardFicaEmFechado`).
 * "Serviço finalizado" também é coluna de fechamento pela régua comum, então
 * a venda continua contando.
 *
 * Devolve `null` (e o card fica onde está) quando:
 * - o card está em "Fechado";
 * - não há card (O.S. de balcão sem contato);
 * - o funil não tem a coluna, ou tem mais de uma candidata.
 *
 * É separado da troca de coluna porque quem chama precisa da resposta ANTES de
 * lançar a venda: com plano, a venda é lançada sem mover para "Fechado".
 */
export const planejarCardDaOsConcluida = async (
  serviceOrder: ServiceOrder,
  companyId: number
): Promise<PlanoDoCard | null> => {
  const ticket = await cardDaOs(serviceOrder, companyId);
  if (!ticket) return null;

  const funil = await pipelineDoTicket(companyId, ticket.pipelineId);
  if (!funil) return null;

  const colunas = await Tag.findAll({
    where: { companyId, kanban: 1, pipelineId: funil },
    attributes: ["id", "name", "papel"]
  });

  const coluna = escolherColunaDeServicoFinalizado(
    colunas.map(c => ({ id: c.id, name: c.name, papel: (c as any).papel }))
  );
  if (!coluna) return null;

  const atual = await colunaAtualDoCard(ticket.id, companyId);
  if (cardFicaEmFechado(atual, await getClosedTagId(companyId, ticket), coluna.id)) {
    return null;
  }

  return { ticketId: ticket.id, tagId: coluna.id, tagName: coluna.name };
};

/**
 * Leva o card para "Serviço finalizado" SEM disparar as automações "ao
 * entrar" da coluna.
 *
 * Quem avisa o cliente é a própria O.S. (o aviso de status, por template fora
 * da janela). A automação da coluna manda o mesmo recado (`pronto_retirada`
 * na Oficial TI e na Jacell): dispará-la aqui faria o cliente receber dois.
 * Card arrastado À MÃO continua disparando — quem decide isso é o arrastar, que
 * não passa por aqui.
 *
 * Passa pelo `SetTicketKanbanColumnService`, a implementação única de trocar
 * de coluna: linha do tempo (no nome de quem concluiu a O.S.), funil, comissão,
 * Caixa e conversões vêm de lá. Ele não dispara automação nenhuma — é quem
 * chama que decide, e aqui a decisão é não disparar.
 *
 * Nunca lança: roda depois de a O.S. já ter mudado de status.
 */
const MoverCardDaOsConcluidaService = async ({
  serviceOrder,
  companyId,
  status,
  userId = null,
  plano
}: {
  serviceOrder: ServiceOrder;
  companyId: number;
  status: string;
  userId?: number | null;
  /** já calculado por quem chama; ausente = calcula aqui */
  plano?: PlanoDoCard | null;
}): Promise<{ movido: boolean; motivo?: string }> => {
  try {
    if (status !== STATUS_QUE_VIRA_VENDA) return { movido: false, motivo: "status" };

    const alvo =
      plano !== undefined ? plano : await planejarCardDaOsConcluida(serviceOrder, companyId);
    if (!alvo) return { movido: false, motivo: "sem_coluna" };

    const { moved } = await SetTicketKanbanColumnService({
      ticketId: alvo.ticketId,
      tagId: alvo.tagId,
      companyId,
      actionUserId: userId
    });

    logger.info(
      `[os-card] O.S. ${serviceOrder.id} concluída: card ${alvo.ticketId} ${
        moved ? "levado" : "já estava"
      } em "${alvo.tagName}" (sem automação de entrada)`
    );
    return { movido: moved };
  } catch (err) {
    logger.error(`[os-card] falha ao mover o card da O.S. ${serviceOrder?.id}: ${err}`);
    return { movido: false, motivo: "erro" };
  }
};

export default MoverCardDaOsConcluidaService;
