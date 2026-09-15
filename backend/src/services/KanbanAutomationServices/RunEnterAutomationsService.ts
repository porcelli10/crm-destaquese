import { logger } from "../../utils/logger";
import KanbanAutomation from "../../models/KanbanAutomation";
import Tag from "../../models/Tag";
import ExecuteAutomationActionsService from "./ExecuteAutomationActionsService";

export const parseJson = (raw: string): any => {
  try {
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

// Converte uma automação LEGADA (trigger/action/config) em lista de ações.
const legacyActions = (auto: KanbanAutomation): any[] => {
  const cfg = parseJson(auto.config) || {};
  if (auto.action === "message") return [{ type: "message", body: cfg.body }];
  if (auto.action === "template")
    return [
      {
        type: "template",
        templateName: cfg.templateName,
        languageCode: cfg.languageCode
      }
    ];
  if (auto.action === "webhook")
    return [{ type: "webhook", webhookUrl: cfg.webhookUrl }];
  if (auto.action === "move")
    return [{ type: "move_column", targetTagId: cfg.targetTagId }];
  return [];
};

/**
 * Retorna as ações a executar para um dado evento ("on_enter" | "on_leave"),
 * ou null se a automação não dispara nesse evento. Suporta o schema novo
 * (triggers/actions JSON) e o legado (trigger/action/config).
 */
export const resolveActionsForEvent = (
  auto: KanbanAutomation,
  event: string
): any[] | null => {
  const triggers = parseJson(auto.triggers);
  if (Array.isArray(triggers)) {
    const hit = triggers.some((t: any) => t && t.type === event);
    if (!hit) return null;
    const actions = parseJson(auto.actions);
    return Array.isArray(actions) ? actions : [];
  }
  // Legado: só "on_enter"
  if (event === "on_enter" && auto.trigger === "on_enter") {
    return legacyActions(auto);
  }
  return null;
};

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
