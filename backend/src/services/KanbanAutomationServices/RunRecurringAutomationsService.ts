import * as Sentry from "@sentry/node";
import { logger } from "../../utils/logger";
import KanbanAutomation from "../../models/KanbanAutomation";
import Tag from "../../models/Tag";
import { parseJson } from "./acoesDaAutomacao";
import { executarNosCardsDaColuna } from "./ExecutarRetroativamenteService";
import { EVENTO_RECORRENTE, estaNaHora, gatilhoRecorrente } from "./recorrencia";

/**
 * As automações com "Execução recorrente" cuja hora chegou. Rodado pelo
 * monitor Bull a cada `INTERVALO_DO_MONITOR_MIN` minutos.
 *
 * ## O que "recorrente" quer dizer aqui
 *
 * Nos dias e no horário marcados, a automação roda em TODOS os cards que
 * estão na coluna naquele momento — o mesmo núcleo do retroativo
 * (`executarNosCardsDaColuna`): só `open`/`pending`, teto de 500, em série,
 * com registro por card e o gatilho `recurring` na gaveta. "Todo sábado às
 * 9h mandar o template X para quem está em Orçamento enviado" é exatamente
 * isto. Pedido do Fabio em 2026-09-18.
 *
 * ## Por que não há marcador de "já rodou"
 *
 * A janela de `estaNaHora` cai em uma passada só do monitor. Um marcador em
 * `settings` seria apagado pelo próprio builder no próximo Salvar (ele grava
 * `settings` inteiro), e uma coluna nova exigiria migration para guardar o
 * que a janela já garante.
 *
 * Best-effort por automação: uma que estoura não derruba as das outras
 * empresas.
 */
const RunRecurringAutomationsService = async (
  agora: number = Date.now()
): Promise<void> => {
  const automations = await KanbanAutomation.findAll({
    where: { active: true },
    include: [{ model: Tag, attributes: ["id", "name"], required: false }]
  });

  for (const auto of automations) {
    try {
      const gatilho = gatilhoRecorrente(parseJson(auto.triggers));
      if (!gatilho || !estaNaHora(gatilho, agora)) continue;

      const actions = parseJson(auto.actions);
      if (!Array.isArray(actions) || !actions.length) continue;

      // eslint-disable-next-line no-await-in-loop
      const r = await executarNosCardsDaColuna({
        auto,
        actions,
        companyId: auto.companyId,
        event: EVENTO_RECORRENTE,
        actionUserId: null
      });

      logger.info(
        `[KanbanAutomation] recorrente "${auto.name}" (${auto.id}): ${r.executados} de ${r.elegiveis} cards (empresa ${auto.companyId})`
      );
    } catch (err: any) {
      Sentry.captureException(err);
      logger.error(
        `[KanbanAutomation] recorrente (auto ${auto.id}) falhou: ${err?.message || err}`
      );
    }
  }
};

export default RunRecurringAutomationsService;
