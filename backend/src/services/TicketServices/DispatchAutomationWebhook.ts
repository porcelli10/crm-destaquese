import axios from "axios";
import { empresaEstaPausada } from "../../helpers/empresaPausada";
import postComNovaTentativa from "../../helpers/postComNovaTentativa";
import * as Sentry from "@sentry/node";
import { logger } from "../../utils/logger";
import { webhooksParaAConexao } from "../AutomationWebhookServices/ListAutomationWebhooksService";
import { ocultarSegredo } from "../../helpers/urlDoAgente";
import {
  EVENTOS_QUE_RETOMAM_O_AGENTE,
  agenteTravadoPelaColuna
} from "./AgenteTravadoPelaColunaService";
import { casoFechadoDoTicket } from "./CardEmColunaDeFechamentoService";

/** Eventos que soltam o agente e por isso levam a marca de caso fechado. */
export const EVENTOS_DE_CASO_FECHADO = new Set([
  "ticket.returned",
  "ticket.closed",
  "ticket.reopened"
]);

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
 * ## A coluna que segura o agente pausado
 *
 * Um evento que RETOMARIA o agente (`ticket.returned`, `ticket.closed`,
 * `agent.resume`) é engolido enquanto o card estiver numa coluna do Kanban
 * marcada com `manterAgentePausado`. A guarda mora AQUI, e não nos três
 * chamadores, porque este é o gargalo único de tudo que fala com o agente:
 * nenhum caminho escapa, inclusive os que ainda não existem. Espalhada, ela
 * divergiria — um caminho respeitaria a trava e o outro não, e o sintoma seria
 * "às vezes o robô volta sozinho".
 *
 * O evento que PAUSA continua passando: numa coluna cuja regra é "fique
 * pausado", pausar é o comportamento desejado.
 *
 * Nunca lança: qualquer erro é logado e engolido para não afetar o fluxo.
 */

interface Resultado {
  /** O evento chegou a ser enviado a algum destino? */
  despachado: boolean;
  /**
   * Foi a trava da coluna que o segurou.
   *
   * Existe para quem PRECISA contar isso de volta: a ação "Retomar o agente de
   * IA" de uma automação escreve o motivo na gaveta de execuções, e sem
   * distinguir "não havia destino" de "a coluna segura" o registro diria a
   * coisa errada para quem abre a gaveta justamente para entender por que o
   * robô não voltou.
   */
  bloqueadoPelaColuna?: boolean;
}

const DispatchAutomationWebhook = async (
  companyId: number,
  payload: Record<string, any>,
  whatsappId?: number | null
): Promise<Resultado> => {
  try {
    // Empresa pausada: nenhum evento (pausar, retomar, mensagem) vai ao agente.
    if (await empresaEstaPausada(companyId)) {
      return { despachado: false, bloqueadoPelaColuna: false };
    }

    /*
     * Só os eventos de retomada pagam esta consulta, e só quando o payload diz
     * de qual atendimento se trata. O `message.received` é o evento mais
     * frequente do sistema e não encosta nela.
     */
    const ticketId = Number(payload?.ticketId);
    if (EVENTOS_QUE_RETOMAM_O_AGENTE.has(payload?.event) && ticketId) {
      if (await agenteTravadoPelaColuna(companyId, ticketId)) {
        logger.info(
          `Automation webhook SEGURADO (${payload?.event}, company ${companyId}, ` +
            `ticket ${ticketId}): o card está numa coluna que mantém o agente pausado`
        );
        return { despachado: false, bloqueadoPelaColuna: true };
      }
    }

    /*
     * CASO FECHADO (2026-11-23): o card está em "Fechado"/"Serviço finalizado"
     * quando o atendimento é devolvido, finalizado ou reaberto. O caso pode ter
     * sido resolvido na bancada, sem conversa no WhatsApp. O agente volta, mas
     * com `casoFechado` ele não fala sozinho (pergunta antiga, follow-up) e
     * trata a próxima mensagem do cliente como assunto novo. Best-effort: sem
     * a marca o evento segue como antes.
     */
    if (EVENTOS_DE_CASO_FECHADO.has(payload?.event) && ticketId) {
      try {
        const caso = await casoFechadoDoTicket(companyId, ticketId);
        if (caso) {
          payload = {
            ...payload,
            casoFechado: true,
            colunaDeFechamento: caso.coluna,
            clienteVoltouAposFechar: caso.clienteVoltou
          };
        }
      } catch (erro: any) {
        logger.warn(
          `Automation webhook (${payload?.event}, company ${companyId}, ticket ${ticketId}): ` +
            `não conferi o caso fechado: ${erro?.message || erro}`
        );
      }
    }

    const destinos = await webhooksParaAConexao(companyId, whatsappId);
    if (!destinos.length) return { despachado: false };

    await Promise.all(
      destinos.map(async destino => {
        const { url } = destino;
        try {
          await postComNovaTentativa(
            url,
            payload,
            { timeout: 15000 },
            `Automation webhook (${payload?.event}, company ${companyId})`
          );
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

    return { despachado: true };
  } catch (err: any) {
    // Sobra o que acontecer ANTES dos envios (a consulta): o erro de cada POST
    // já foi tratado um a um lá dentro.
    Sentry.captureException(err);
    logger.error(
      `Erro no automation webhook (${payload?.event}, company ${companyId}): ${
        err?.message || String(err)
      }`
    );
    return { despachado: false };
  }
};

export default DispatchAutomationWebhook;
