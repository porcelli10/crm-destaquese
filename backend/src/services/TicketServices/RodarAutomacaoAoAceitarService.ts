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
  /**
   * A etiqueta "Suporte" que o card TINHA no instante do aceite (o aceite a tira
   * antes de chegar aqui). Com ela, as automações penduradas na etiqueta rodam
   * também — ver o bloco "aceito a partir do Suporte" abaixo.
   */
  etiquetaDeSuporteId?: number | null;
}

/**
 * Gatilho "Atendimento aceito" das automações do Kanban (2026-10-27): roda as
 * automações da coluna em que o card ESTÁ no instante do aceite — ou as da raia
 * "Em aberto" do funil, quando o card não tem coluna.
 *
 * ## Aceito a partir do Suporte (2026-10-28)
 *
 * "Suporte" é uma ETIQUETA, não uma coluna: o card espera gente na etapa em que
 * estava (Agendado, Aguardando cliente, sem etapa…). Rodar só as automações da
 * coluna deixava o pedido mais comum — "assumiu do Suporte → vai para a etapa
 * da equipe" — dependendo de uma automação em CADA etapa, e quebrando na etapa
 * nova. Medido na IBTECH (empresa 9) entre 27 e 28/10: dos aceites de cards
 * com a etiqueta, só os que estavam nas duas colunas com a automação se moviam
 * (83 de 84); os ~100 em outras etapas ou sem etapa ficavam onde estavam.
 *
 * Agora as automações penduradas na etiqueta Suporte (a mesma porta do "ao
 * entrar" e do "parado") rodam no aceite, ANTES das da coluna: uma automação
 * na etiqueta cobre todas as etapas. Quem não pendurar nada nela não vê
 * diferença.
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
  actionUserId = null,
  etiquetaDeSuporteId = null
}: Request): Promise<void> => {
  try {
    // A coluna é lida ANTES da etiqueta rodar: a automação da etiqueta costuma
    // MOVER o card, e as da coluna são as de onde ele estava no aceite.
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

    if (etiquetaDeSuporteId) {
      await RunEnterAutomationsService({
        ticketId,
        tagId: etiquetaDeSuporteId,
        companyId,
        event: GATILHO_AO_ACEITAR,
        actionUserId
      });
    }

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
