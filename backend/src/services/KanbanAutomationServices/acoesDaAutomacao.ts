import KanbanAutomation from "../../models/KanbanAutomation";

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
 *
 * Morava em `RunEnterAutomationsService` e saiu em 2026-09-18, quando a
 * execução ADIADA para o expediente passou a precisar dela: aquele serviço
 * importa o adiamento, e o adiamento importando aquele serviço fecharia um
 * ciclo. Reexportada de lá.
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

/**
 * Rótulo do gatilho gravado em `KanbanAutomationRuns.event` quando alguém
 * mandou rodar a automação nos cards que JÁ estavam na coluna. A gaveta de
 * execuções precisa distingui-lo de "o card entrou": na hora de investigar
 * por que um cliente recebeu a mensagem, as duas respostas são diferentes.
 */
export const EVENTO_RETROATIVO = "retroactive";

/**
 * De qual gatilho saem as AÇÕES de um evento. O retroativo roda as ações de
 * entrada — é "como se o card tivesse entrado agora" —, mas fica registrado
 * com o próprio nome.
 */
export const gatilhoDasAcoes = (event: string): string =>
  event === EVENTO_RETROATIVO ? "on_enter" : event;

/**
 * As ações a rodar para um evento QUALQUER, inclusive os que não são gatilho
 * de coluna: o retroativo usa as de entrada, e o "idle" (automação por tempo) e o
 * "recurring" usam a lista inteira — o `RunIdleAutomationsService` não filtra por gatilho,
 * ele já escolheu a automação pelo `idle_column`/`no_interaction`. É o que a
 * execução ADIADA chama, porque ela recebe o evento de quem adiou.
 */
export const acoesParaEvento = (
  auto: KanbanAutomation,
  event: string
): any[] => {
  if (event === "idle" || event === "recurring" || event === "client_waiting") {
    const actions = parseJson(auto.actions);
    return Array.isArray(actions) ? actions : [];
  }
  return resolveActionsForEvent(auto, gatilhoDasAcoes(event)) ?? [];
};
