import axios from "axios";
import * as Sentry from "@sentry/node";
import { logger } from "../../utils/logger";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import { lerWebhooksDeAutomacao } from "../../helpers/webhooksDeAutomacao";

/**
 * Envia (best-effort) um evento para os "Webhooks de automação (IA)"
 * configurados no painel em Configurações (Setting key "automationWebhookUrl").
 *
 * Recebe tanto mensagens recebidas (event: "message.received") quanto eventos
 * do CRM (event: "ticket.accepted"). Uso típico: um agente de IA / n8n que
 * responde às mensagens e pausa quando um humano assume o ticket.
 *
 * ## São vários endereços, e cada um falha sozinho (2026-08-20)
 *
 * O campo passou a aceitar mais de uma URL — ver `helpers/webhooksDeAutomacao`
 * para o formato e o teto. Aqui o que importa é a consequência: os envios saem
 * **em paralelo**, e o resultado de um não interfere no outro.
 *
 * - **Paralelo, não em fila.** Cada POST tem 15s de tolerância; em série, um
 *   destino lento seguraria os demais e o agente receberia o evento atrasado
 *   por causa de um n8n fora do ar.
 * - **`allSettled`, e cada um com o próprio log.** Um destino que responde 500
 *   não pode abortar os outros — e um log que dissesse só "falhou" sem dizer
 *   QUAL endereço seria inútil justamente quando há mais de um.
 *
 * Nunca lança: qualquer erro é logado e engolido para não afetar o fluxo.
 */
const DispatchAutomationWebhook = async (
  companyId: number,
  payload: Record<string, any>
): Promise<void> => {
  try {
    const setting = await ListSettingsServiceOne({
      companyId,
      key: "automationWebhookUrl"
    });

    const { urls, cortados } = lerWebhooksDeAutomacao(setting?.value);
    if (!urls.length) {
      return; // não configurado / nenhuma URL válida
    }

    if (cortados.length) {
      // Teto que descarta calado se lê como "configurei e não funciona".
      logger.warn(
        `Automation webhook: ${cortados.length} endereço(s) além do limite ` +
          `foram ignorados (company ${companyId}): ${cortados.join(", ")}`
      );
    }

    await Promise.all(
      urls.map(async url => {
        try {
          await axios.post(url, payload, { timeout: 15000 });
          logger.info(
            `Automation webhook enviado (${payload?.event}, company ${companyId}) -> ${url}`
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
              `HTTP ${err?.response?.status || "?"}) -> ${url}: ${detalhe}`
          );
        }
      })
    );
  } catch (err: any) {
    // Sobra o que acontecer ANTES dos envios (leitura do Setting): o erro de
    // cada POST já foi tratado um a um lá dentro.
    Sentry.captureException(err);
    logger.error(
      `Erro no automation webhook (${payload?.event}, company ${companyId}): ${
        err?.message || String(err)
      }`
    );
  }
};

export default DispatchAutomationWebhook;
