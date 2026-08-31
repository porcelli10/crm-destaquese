import KanbanAutomationRun, {
  AcaoExecutada,
  StatusDaExecucao
} from "../../models/KanbanAutomationRun";
import { logger } from "../../utils/logger";

/**
 * Grava o que uma automação do Kanban fez num atendimento.
 *
 * Até 2026-08-31 as automações não deixavam rastro nenhum — o
 * `ExecuteAutomationActionsService` só escrevia no log do container, e o log
 * some. Ficavam sem resposta justamente as perguntas caras: *"este lead já
 * recebeu o template de avaliação?"*, *"por que o cliente foi cutucado duas
 * vezes?"*, *"a automação da coluna Fechado ainda funciona?"*. A única forma de
 * responder era um `docker service logs` com grep, por alguém com acesso à VPS.
 *
 * ## O status tem TRÊS valores, e o terceiro é o que importa
 *
 * | status | quando |
 * |---|---|
 * | `sucesso` | todas as ações deram certo |
 * | `falha` | nenhuma deu |
 * | **`parcial`** | **algumas sim, outras não** |
 *
 * A fila de ações é best-effort: uma que falha **não interrompe as seguintes**.
 * Sem o `parcial`, uma automação de três passos em que o template não saiu mas o
 * card se moveu apareceria como sucesso (escondendo o defeito) ou como falha
 * (afirmando que nada aconteceu). As duas leituras mandam para o lugar errado.
 *
 * ## NUNCA lança, e é a última coisa a rodar
 *
 * Ele é chamado no fim da fila de ações, depois de a automação já ter mandado
 * template, movido card e avisado gente. Um erro ao ANOTAR não pode desfazer o
 * que aconteceu — a mesma regra do `RegistrarEventoDoTicketService` e dos
 * avisos de painel. Falhando, sobra uma linha no log.
 *
 * ## Automação sem ação nenhuma não vira linha
 *
 * Uma automação salva pela metade (lista de ações vazia) executaria "com
 * sucesso" e encheria a gaveta de linhas que não dizem nada. O que existe é uma
 * configuração incompleta, e isso se vê no builder, não aqui.
 */

interface Request {
  ticketId: number;
  companyId: number;
  automationId?: number | null;
  tagId?: number | null;
  automationName?: string | null;
  columnName?: string | null;
  event?: string | null;
  acoes: AcaoExecutada[];
}

export const statusDaExecucao = (acoes: AcaoExecutada[]): StatusDaExecucao => {
  const total = acoes.length;
  const boas = acoes.filter(a => a.ok).length;
  if (boas === total) return "sucesso";
  if (boas === 0) return "falha";
  return "parcial";
};

const RegistrarExecucaoService = async ({
  ticketId,
  companyId,
  automationId = null,
  tagId = null,
  automationName = null,
  columnName = null,
  event = null,
  acoes
}: Request): Promise<void> => {
  try {
    if (!Array.isArray(acoes) || !acoes.length) return;

    await KanbanAutomationRun.create({
      ticketId,
      companyId,
      automationId,
      tagId,
      // Fotografia: renomear a automação ou a coluna amanhã não reescreve o
      // que a tela já contou. Mesma razão de `Tickets.closeReason`.
      automationName,
      columnName,
      event,
      status: statusDaExecucao(acoes),
      actions: JSON.stringify(acoes)
    } as any);
  } catch (erro: any) {
    logger.warn(
      `[execucaoDeAutomacao] falhou ao registrar (ticket ${ticketId}, empresa ${companyId}): ${erro?.message ||
        erro}`
    );
  }
};

export default RegistrarExecucaoService;
