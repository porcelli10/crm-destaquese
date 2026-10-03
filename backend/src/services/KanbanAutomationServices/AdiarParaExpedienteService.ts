import { Op } from "sequelize";
import { logger } from "../../utils/logger";
import Company from "../../models/Company";
import KanbanAutomation from "../../models/KanbanAutomation";
import Tag from "../../models/Tag";
import Ticket from "../../models/Ticket";
import TicketTag from "../../models/TicketTag";
import automacaoAdiadaQueue from "../../libs/automacaoAdiadaQueue";
import {
  dentroDoExpediente,
  proximaAbertura
} from "../../helpers/horarioDeExpediente";
import { pipelinePadrao } from "../PipelineServices/ResolverPipelineService";
import ExecuteAutomationActionsService from "./ExecuteAutomationActionsService";
import { acoesParaEvento } from "./acoesDaAutomacao";

/**
 * O que vai para a fila. Só ids: a automação e o card são RELIDOS na hora de
 * rodar — o que vale é o estado de então, não a fotografia de quando adiou.
 */
export interface AutomacaoAdiada {
  automationId: number;
  ticketId: number;
  companyId: number;
  event: string;
  actionUserId: number | null;
  /** Quando foi adiada, para o log dizer quanto tempo esperou. */
  adiadaEm: number;
}

export const JOB_ADIADO = "AutomacaoAdiada";

/** A automação pede para respeitar o expediente? (`settings.respectBusinessHours`) */
export const respeitaExpediente = (auto: KanbanAutomation): boolean => {
  try {
    const s = auto.settings ? JSON.parse(auto.settings) : null;
    return !!(s && s.respectBusinessHours);
  } catch {
    return false;
  }
};

const horariosDaEmpresa = async (companyId: number): Promise<unknown> => {
  const empresa = await Company.findByPk(companyId, {
    attributes: ["id", "schedules"]
  });
  return empresa?.schedules ?? [];
};

interface Pedido {
  auto: KanbanAutomation;
  ticketId: number;
  companyId: number;
  event: string;
  actionUserId?: number | null;
}

/**
 * Adia a automação para a próxima abertura do expediente, se ela pede isso e
 * a loja está fechada agora. Devolve `true` quando ADIOU — quem chama não
 * executa. `false` = rode agora.
 *
 * ## Por que adiar, e não pular
 *
 * O interruptor "Respeitar horário de expediente" existia desde 2026-07-09
 * gravando `settings.respectBusinessHours`, sem leitor — o mesmo caso do
 * "Executar retroativamente". O que quem o liga quer é o óbvio: o cliente que
 * cai na coluna às 23h recebe o template às 9h, não à meia-noite e não nunca.
 * Pular deixaria o card sem a automação para sempre, em silêncio.
 *
 * ## Sem expediente configurado, roda agora
 *
 * A aba de horários só aparece com "Gerenciamento de Expediente: Empresa"
 * nas Opções, e em 2026-09-18 NENHUMA das 40 empresas tinha um horário
 * preenchido. Segurar a automação numa empresa sem horário seria uma automação
 * que nunca dispara, sem nada dizendo por quê. O builder avisa disso ao lado
 * do interruptor.
 *
 * Nunca lança: uma falha ao ler o horário vira "rode agora" com uma linha no
 * log — o comportamento de sempre.
 */
export const adiarParaExpediente = async ({
  auto,
  ticketId,
  companyId,
  event,
  actionUserId = null
}: Pedido): Promise<boolean> => {
  if (!respeitaExpediente(auto)) return false;

  try {
    const horarios = await horariosDaEmpresa(companyId);
    const agora = Date.now();
    if (dentroDoExpediente(horarios, agora)) return false;

    const abertura = proximaAbertura(horarios, agora);
    if (abertura === null) return false;

    const delay = Math.max(0, abertura - agora);
    await automacaoAdiadaQueue.add(
      JOB_ADIADO,
      {
        automationId: auto.id,
        ticketId,
        companyId,
        event,
        actionUserId,
        adiadaEm: agora
      } as AutomacaoAdiada,
      { delay, removeOnComplete: true, removeOnFail: 500 }
    );

    logger.info(
      `[KanbanAutomation] "${auto.name}" (${auto.id}) adiada para o expediente: ticket ${ticketId}, roda em ${new Date(
        abertura
      ).toISOString()} (empresa ${companyId})`
    );
    return true;
  } catch (err: any) {
    logger.warn(
      `[KanbanAutomation] falha ao adiar para o expediente (auto ${auto.id}, ticket ${ticketId}): ${err?.message}; rodando agora`
    );
    return false;
  }
};

/**
 * O card ainda está na coluna da automação?
 *
 * Entre adiar e rodar passam horas, e nesse tempo alguém pode ter arrastado
 * o card — mandar o template da coluna "Orçamento" para quem já está em
 * "Fechado" seria a automação falando de um passo que já passou. É a mesma
 * guarda do funil de mensagens: sair da coluna é o cancelar que já existe.
 */
export const cardAindaNaColuna = async (
  auto: KanbanAutomation,
  ticketId: number,
  companyId: number
): Promise<boolean> => {
  if (auto.tagId !== null && auto.tagId !== undefined) {
    const vinculo = await TicketTag.findOne({
      where: { ticketId, tagId: auto.tagId }
    });
    return !!vinculo;
  }

  // Raia "Em aberto": no funil da automação e sem nenhuma coluna de Kanban.
  const ticket = await Ticket.findOne({
    where: { id: ticketId, companyId },
    attributes: ["id", "pipelineId"]
  });
  if (!ticket) return false;
  const padrao = await pipelinePadrao(companyId);
  const funilDoTicket = ticket.pipelineId ?? padrao?.id ?? null;
  if (funilDoTicket !== auto.pipelineId) return false;

  const colunas = await Tag.findAll({
    where: { companyId, kanban: 1 },
    attributes: ["id"]
  });
  if (!colunas.length) return true;
  const emColuna = await TicketTag.findOne({
    where: { ticketId, tagId: { [Op.in]: colunas.map(c => c.id) } }
  });
  return !emColuna;
};

/**
 * Roda uma automação que foi adiada. Chamado pelo processador da fila.
 *
 * NUNCA lança: um job que estoura não pode derrubar os dos outros cards.
 */
const ExecutarAutomacaoAdiadaService = async (
  job: AutomacaoAdiada
): Promise<void> => {
  try {
    const auto = await KanbanAutomation.findOne({
      where: { id: job.automationId, companyId: job.companyId },
      include: [{ model: Tag, attributes: ["id", "name"], required: false }]
    });

    // Apagada ou desligada no meio do caminho: quem desligou quis parar.
    if (!auto || !auto.active) {
      logger.info(
        `[KanbanAutomation] adiada ${job.automationId} não roda: automação apagada ou inativa`
      );
      return;
    }

    // "Ao SAIR" da coluna: o card, por definição, já não está nela. Exigir
    // que estivesse fazia toda automação de saída adiada pelo expediente ser
    // descartada na hora de rodar — ela nunca disparava.
    if (
      job.event !== "on_leave" &&
      !(await cardAindaNaColuna(auto, job.ticketId, job.companyId))
    ) {
      logger.info(
        `[KanbanAutomation] adiada "${auto.name}" não roda: ticket ${job.ticketId} saiu da coluna`
      );
      return;
    }

    // A loja pode ter mudado o horário enquanto o job esperava; se ainda está
    // fechada, espera de novo — nunca dispara fora do expediente.
    if (
      await adiarParaExpediente({
        auto,
        ticketId: job.ticketId,
        companyId: job.companyId,
        event: job.event,
        actionUserId: job.actionUserId
      })
    ) {
      return;
    }

    const actions = acoesParaEvento(auto, job.event);
    if (!actions.length) return;

    await ExecuteAutomationActionsService(actions, job.ticketId, job.companyId, {
      automacao: auto.name,
      coluna: (auto as any).tag?.name ?? null,
      actionUserId: job.actionUserId,
      automationId: auto.id,
      tagId: auto.tagId ?? null,
      event: job.event
    });

    logger.info(
      `[KanbanAutomation] adiada "${auto.name}" rodou no ticket ${job.ticketId} depois de ${Math.round(
        (Date.now() - job.adiadaEm) / 60000
      )} min`
    );
  } catch (err: any) {
    logger.error(
      `[KanbanAutomation] adiada ${job.automationId} falhou no ticket ${job.ticketId}: ${err?.message || err}`
    );
  }
};

export default ExecutarAutomacaoAdiadaService;
