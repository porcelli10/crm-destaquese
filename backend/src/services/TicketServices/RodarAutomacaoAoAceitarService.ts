import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import { logger } from "../../utils/logger";
import RunEnterAutomationsService from "../KanbanAutomationServices/RunEnterAutomationsService";
import { raiaDoFunil } from "../PipelineServices/ResolverPipelineService";

/** O gatilho gravado em `KanbanAutomations.triggers` e em `KanbanAutomationRuns.event`. */
export const GATILHO_AO_ACEITAR = "on_accept";

interface Request {
  ticketId: number;
  companyId: number;
  pipelineId: number | null;
  /** Quem clicou em Aceitar — o aviso de painel não anuncia a ninguém o próprio clique. */
  actionUserId?: number | null;
}

/**
 * Gatilho "Atendimento aceito" das automações do Kanban (2026-10-27): roda as
 * automações da coluna em que o card ESTÁ no instante do aceite — ou as da raia
 * "Em aberto" do funil, quando o card não tem coluna.
 *
 * Quem chama é o ramo `pending -> open` do `UpdateTicketService`, o mesmo que
 * despacha `ticket.accepted` e carimba o "aceitou" na linha do tempo: a pergunta
 * "isto é um aceite?" tem uma resposta só.
 *
 * **NUNCA rejeita**: é disparado sem `await` no meio do aceite, e no Node uma
 * promessa solta que rejeita derruba o processo.
 */
const RodarAutomacaoAoAceitarService = async ({
  ticketId,
  companyId,
  pipelineId,
  actionUserId = null
}: Request): Promise<void> => {
  try {
    const colunas = await TicketTag.findAll({
      where: { ticketId },
      include: [
        {
          model: Tag,
          where: { kanban: 1, companyId },
          attributes: ["id"],
          required: true
        }
      ],
      attributes: ["tagId"]
    });

    if (colunas.length) {
      for (const c of colunas) {
        await RunEnterAutomationsService({
          ticketId,
          tagId: c.tagId,
          companyId,
          event: GATILHO_AO_ACEITAR,
          actionUserId
        });
      }
      return;
    }

    const raia = await raiaDoFunil(companyId, pipelineId);
    if (!raia) return;
    await RunEnterAutomationsService({
      ticketId,
      tagId: null,
      pipelineId: raia.pipelineId,
      nomeDaRaia: raia.nome,
      companyId,
      event: GATILHO_AO_ACEITAR,
      actionUserId
    });
  } catch (err: any) {
    logger.error(
      `[automacao ao aceitar] ticket ${ticketId}: ${err?.message || err}`
    );
  }
};

export default RodarAutomacaoAoAceitarService;
