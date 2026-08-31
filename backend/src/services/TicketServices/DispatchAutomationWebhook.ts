import axios from "axios";
import * as Sentry from "@sentry/node";
import { logger } from "../../utils/logger";
import { webhooksParaAConexao } from "../AutomationWebhookServices/ListAutomationWebhooksService";
import { ocultarSegredo } from "../../helpers/urlDoAgente";

/**
 * Envia (best-effort) um evento para os "Webhooks de automação (IA)" da
 * empresa — e só para os que dizem respeito à CONEXÃO em que o evento
 * aconteceu.
 *
 * Recebe tanto mensagens recebidas (event: "message.received") quanto eventos
 * do CRM (event: "ticket.accepted"). Uso típico: um agente de IA / n8n que
 * responde às mensagens e pausa quando um humano assume o ticket.
 *
 * ## Por conexão, e não por empresa (2026-08-20)
 *
 * Era um endereço único por empresa (`Settings.automationWebhookUrl`). Isso não
 * expressava o cliente com DUAS conexões e dois agentes: os eventos que pausam
 * e retomam a IA saíam de um lugar só, então ou um dos agentes nunca era
 * pausado, ou os dois recebiam tudo e o agente errado pausava um contato que
 * não é dele — o que acontece de verdade quando o mesmo cliente fala com os
 * dois números da loja.
 *
 * Hoje cada destino é uma linha em `AutomationWebhooks`, com conexão ou sem
 * (nula = todas). Quem resolve a lista é `webhooksParaAConexao`, e o `where`
 * dele é a regra: **os da conexão MAIS os globais**.
 *
 * ## O `whatsappId` é obrigação de quem chama
 *
 * Um evento sem conexão só alcança os webhooks globais. É a escolha segura:
 * mandar para todas as conexões um evento que não se sabe de quem é acordaria
 * o agente errado — exatamente o defeito que esta mudança existe para corrigir.
 *
 * ## Cada destino falha sozinho
 *
 * - **Paralelo, não em fila.** Cada POST tem 15s de tolerância; em série, um
 *   destino lento seguraria os demais e o agente receberia o evento atrasado
 *   por causa de um n8n fora do ar.
 * - **Cada um com o próprio log, COM a URL.** Um destino que responde 500 não
 *   pode abortar os outros, e "falhou" sem dizer qual é inútil quando há mais
 *   de um.
 *
 * Nunca lança: qualquer erro é logado e engolido para não afetar o fluxo.
 */
const DispatchAutomationWebhook = async (
  companyId: number,
  payload: Record<string, any>,
  whatsappId?: number | null
): Promise<void> => {
  try {
    const destinos = await webhooksParaAConexao(companyId, whatsappId);
    if (!destinos.length) return;

    await Promise.all(
      destinos.map(async destino => {
        const { url } = destino;
        try {
          await axios.post(url, payload, { timeout: 15000 });
          logger.info(
            `Automation webhook enviado (${payload?.event}, company ${companyId}, ` +
              `conexão ${destino.whatsappId ?? "todas"}) -> ${ocultarSegredo(url)}`
          );
        } catch (err: any) {
          Sentry.captureException(err);
          // O corpo da resposta costuma ser objeto: interpolar direto vira
          // "[object Object]" e o log não serve para nada.
          const detalhe = err?.response?.data
            ? JSON.stringify(err.response.data)
            : err?.message || String(err);
          logger.error(
            `Erro no automation webhook (${payload?.event}, company ${companyId}, ` +
              `HTTP ${err?.response?.status || "?"}) -> ${ocultarSegredo(url)}: ${detalhe}`
          );
        }
      })
    );
  } catch (err: any) {
    // Sobra o que acontecer ANTES dos envios (a consulta): o erro de cada POST
    // já foi tratado um a um lá dentro.
    Sentry.captureException(err);
    logger.error(
      `Erro no automation webhook (${payload?.event}, company ${companyId}): ${
        err?.message || String(err)
      }`
    );
  }
};

export default DispatchAutomationWebhook;
