import axios from "axios";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import { webhooksParaAConexao } from "../AutomationWebhookServices/ListAutomationWebhooksService";
import { derivarUrlsDoAgente, ocultarSegredo } from "../../helpers/urlDoAgente";
import { logger } from "../../utils/logger";

/**
 * Pausa ou retoma o agente de IA **num contato**, a pedido de uma automação do
 * Kanban.
 *
 * ## O endpoint já existia; o que faltava era quem chamasse
 *
 * O agente expõe `POST …/api/crm/<cliente>/pausar` e `/retomar` desde antes
 * disto, e o comentário dele diz com todas as letras que foi feito para "o
 * botão do CRM" — botão que nunca existiu. Ele grava `trava: true,
 * motivoPausa: "crm"` no lead e, ao retomar, zera o contador de anti-loop.
 *
 * Até aqui a única forma de calar o robô era ACEITAR o atendimento (que dispara
 * `ticket.accepted`), ou seja, pagar junto a troca de dono e a ida do card para
 * a aba Equipe. Alguns clientes já improvisavam: a Tupã tem uma coluna de
 * Kanban chamada **"Pausar IA"** que, até 2026-08-31, não fazia absolutamente
 * nada — 0 cards, porque ninguém demorou a descobrir que não funcionava.
 *
 * ## O endereço e o segredo NÃO são configuração nova
 *
 * Os dois estão dentro do webhook de automação que a empresa já cadastrou
 * (`…/api/crm/<cliente>/evento?secret=…`). `derivarUrlsDoAgente` troca o último
 * segmento; a query string — onde mora o segredo — não é tocada.
 *
 * ## Por CONEXÃO, e isso não é detalhe
 *
 * A lista sai de `webhooksParaAConexao`, a mesma que os eventos usam: os
 * webhooks daquela conexão MAIS os globais. A Ritech tem duas conexões e DOIS
 * agentes; mandar a pausa para o endereço errado calaria um contato que não é
 * daquele agente e deixaria o certo respondendo. É o defeito que fez a tabela
 * `AutomationWebhooks` deixar de ser um campo por empresa, em 2026-08-20.
 *
 * ## Detalhes que não são preferência
 *
 * - **Todos os endereços deriváveis, não só o primeiro.** É o oposto da ficha,
 *   que fica com um: a ficha é do CONTATO e a memória do agente é por telefone,
 *   então basta um. Aqui, restringida à conexão, a lista pode ter mais de um
 *   agente — e pausar em um só deixa o outro respondendo por cima.
 * - **O segredo sai do log.** O `DispatchAutomationWebhook` loga a URL inteira,
 *   e o `?secret=` aparece em texto puro nos logs de produção. Não repeti isso:
 *   o host e o caminho já dizem qual destino falhou, que é para o que o log
 *   serve.
 * - **Cada destino falha sozinho, em paralelo.** Em série, um agente fora do ar
 *   seguraria os 15s e a pausa chegaria atrasada ao outro.
 * - **NUNCA lança.** Roda no meio da fila de ações, entre mandar um template e
 *   mover o card: um erro ao pausar não pode desfazer o que já aconteceu nem
 *   derrubar a ação seguinte.
 * - **Sem contato com número, não há o que pausar.** O agente identifica o lead
 *   pelo telefone; sem ele, a chamada seria recusada com 400 do outro lado.
 */

export type AcaoDoAgente = "pausar" | "retomar";

interface Request {
  ticketId: number;
  companyId: number;
  acao: AcaoDoAgente;
  /** Nome da automação e da coluna, só para o log dizer de onde veio. */
  automacao?: string | null;
  coluna?: string | null;
}

interface Resultado {
  /** Quantos agentes aceitaram a ordem. */
  enviados: number;
  /** Por que não deu, quando `enviados` é zero. */
  motivo?: string;
}

const TEMPO_LIMITE_MS = 15000;

const ControlarAgenteDeIaService = async ({
  ticketId,
  companyId,
  acao,
  automacao = null,
  coluna = null
}: Request): Promise<Resultado> => {
  const origem = `automação "${automacao ?? "?"}"${
    coluna ? ` (coluna ${coluna})` : ""
  }`;

  try {
    const ticket = await Ticket.findOne({
      where: { id: ticketId, companyId },
      attributes: ["id", "uuid", "whatsappId"],
      include: [{ model: Contact, as: "contact", attributes: ["id", "number"] }]
    });

    if (!ticket) return { enviados: 0, motivo: "atendimento não encontrado" };

    const numero = (ticket as any).contact?.number;
    if (!numero) {
      logger.warn(
        `[agenteIA] ${acao}: ticket ${ticketId} (empresa ${companyId}) sem número de contato — ${origem}`
      );
      return { enviados: 0, motivo: "contato sem número" };
    }

    const destinos = await webhooksParaAConexao(companyId, ticket.whatsappId);
    const urls = derivarUrlsDoAgente(
      destinos.map(d => d.url),
      acao
    );

    if (!urls.length) {
      /*
       * Sem endereço do agente, a ação não faz nada — e isso precisa aparecer.
       * A empresa pode ter só um n8n cadastrado (que não tem rota de pausa), ou
       * nenhum webhook na conexão daquele atendimento. Nos dois casos o card se
       * move e o robô continua respondendo, que é o pior desfecho possível para
       * quem montou uma coluna chamada "Pausar IA".
       */
      logger.warn(
        `[agenteIA] ${acao}: nenhum agente configurado para a conexão ${ticket.whatsappId} ` +
          `(empresa ${companyId}, ticket ${ticketId}) — ${origem}`
      );
      return { enviados: 0, motivo: "nenhum agente configurado nesta conexão" };
    }

    const respostas = await Promise.all(
      urls.map(async url => {
        try {
          const { data } = await axios.post(
            url,
            { numero, ticketId, companyId },
            { timeout: TEMPO_LIMITE_MS }
          );
          logger.info(
            `[agenteIA] ${acao} OK para ${ocultarSegredo(url)} ` +
              `(ticket ${ticketId}, empresa ${companyId}) — pausado=${data?.pausado} — ${origem}`
          );
          return true;
        } catch (erro: any) {
          logger.warn(
            `[agenteIA] ${acao} FALHOU em ${ocultarSegredo(url)} ` +
              `(ticket ${ticketId}, empresa ${companyId}): ${erro?.response?.data
                ?.erro || erro?.message || erro}`
          );
          return false;
        }
      })
    );

    return { enviados: respostas.filter(Boolean).length };
  } catch (erro: any) {
    logger.warn(
      `[agenteIA] ${acao} falhou no ticket ${ticketId} (empresa ${companyId}): ${erro?.message ||
        erro}`
    );
    return { enviados: 0, motivo: "erro inesperado" };
  }
};

export default ControlarAgenteDeIaService;
