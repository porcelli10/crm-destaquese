import { logger } from "../../utils/logger";
import KanbanAutomation from "../../models/KanbanAutomation";
import Tag from "../../models/Tag";
import ExecuteAutomationActionsService from "./ExecuteAutomationActionsService";
import { adiarParaExpediente } from "./AdiarParaExpedienteService";
import { parseJson, resolveActionsForEvent } from "./acoesDaAutomacao";

// As duas moram em `acoesDaAutomacao` desde 2026-09-18 (ver lá o porquê).
// Reexportadas para quem já importava daqui.
export { parseJson, resolveActionsForEvent };

interface Request {
  ticketId: number;
  /** NULO = a raia "Em aberto" do funil em `pipelineId` (a raia não é etiqueta). */
  tagId: number | null;
  /** Obrigatório quando `tagId` é nulo: de qual funil é a raia. */
  pipelineId?: number | null;
  /** O nome da raia, para o aviso de painel — a raia não tem Tag para incluir. */
  nomeDaRaia?: string | null;
  companyId: number;
  /** "on_enter" (padrão) | "on_leave" */
  event?: string;
  /**
   * Quem moveu o card, quando foi uma pessoa no painel.
   *
   * Só serve ao aviso de painel, para ele não anunciar a quem moveu o card o
   * clique que essa pessoa acabou de dar. Chega NULO pelos caminhos que não
   * têm gente por trás — a API externa (MoveKanbanCardService, que o agente
   * de IA chama) e as automações por tempo —, e ali não há o que filtrar.
   */
  actionUserId?: number | null;
}

/**
 * Executa as automações de uma coluna para um ticket ao entrar/sair dela.
 * Best-effort: nunca lança (não bloqueia o card).
 */
const RunEnterAutomationsService = async ({
  ticketId,
  tagId,
  pipelineId = null,
  nomeDaRaia = null,
  companyId,
  event = "on_enter",
  actionUserId = null
}: Request): Promise<void> => {
  /*
   * A raia sem funil não existe: `tagId` nulo sem `pipelineId` casaria com as
   * automações de raia de TODOS os funis da empresa, e o card de um quadro
   * receberia o template configurado no outro.
   */
  if (tagId === null && !pipelineId) return;

  /*
   * O include da coluna existe para o aviso de painel, que escreve "Card
   * entrou em Varejo" quando a automação não traz texto próprio. O nome
   * poderia sair de auto.name, e sairia errado: nas empresas desta base a
   * automação se chama como a coluna por coincidência, não por regra.
   */
  const automations = await KanbanAutomation.findAll({
    where:
      tagId === null
        ? { companyId, tagId: null, pipelineId, active: true }
        : { companyId, tagId, active: true },
    include: [{ model: Tag, attributes: ["id", "name"], required: false }]
  });
  if (!automations.length) return;

  for (const auto of automations) {
    const actions = resolveActionsForEvent(auto, event);
    if (!actions) continue;
    try {
      // "Respeitar horário de expediente": fora dele, a automação vai para a
      // fila e roda na próxima abertura. Ver AdiarParaExpedienteService.
      if (
        await adiarParaExpediente({
          auto,
          ticketId,
          companyId,
          event,
          actionUserId
        })
      ) {
        continue;
      }
      await ExecuteAutomationActionsService(actions, ticketId, companyId, {
        automacao: auto.name,
        coluna: (auto as any).tag?.name ?? nomeDaRaia ?? null,
        actionUserId,
        // Para o REGISTRO de execução: os ids permitem filtrar a gaveta por
        // coluna e por automação, e os nomes acima são a fotografia.
        automationId: auto.id,
        tagId,
        event
      });
    } catch (err: any) {
      logger.error(
        `RunEnterAutomations (${event}, auto ${auto.id}) falhou: ${
          err?.message || err
        }`
      );
    }
  }
};

export default RunEnterAutomationsService;
