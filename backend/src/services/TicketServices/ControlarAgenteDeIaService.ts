import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import DispatchAutomationWebhook from "./DispatchAutomationWebhook";
import { webhooksParaAConexao } from "../AutomationWebhookServices/ListAutomationWebhooksService";
import { logger } from "../../utils/logger";

/**
 * Pausa ou retoma o agente de IA **num contato**, a pedido da ação
 * "Pausar/Retomar o agente de IA" de uma automação do Kanban.
 *
 * ## Pelo canal de EVENTO, o mesmo do botão Aceitar
 *
 * A primeira versão (2026-08-31, de manhã) chamava o agente direto em
 * `POST …/api/crm/<cliente>/pausar`. Funcionava e era mais curto — e perdia
 * quatro coisas que só o `/evento` faz:
 *
 * | | `/pausar` (direto) | `/evento` (este) |
 * |---|---|---|
 * | etiqueta **"IA Pausada"** no contato | não | **sim** |
 * | fila de retentativa se o agente estiver fora | não | **sim** |
 * | auditoria "por que o lead X não pausou?" | não | **sim**, 40 eventos |
 * | ao RETOMAR, leva ao bot o que o atendente escreveu | não | **sim** |
 *
 * A última é a que mais pesa, e o caso está escrito no repositório do agente:
 * **Wellington/carlos, 13/08** — o atendente mandou o orçamento (12x 82,83 /
 * R$ 899 à vista) às 13:27, o card foi para "Orçamento Enviado" às 13:28:31 e o
 * bot **reassumiu a negociação sem saber que preço tinha sido dado**. A fala do
 * atendente só existe no CRM; é o caminho de evento que a importa para o
 * histórico do agente antes de soltá-lo.
 *
 * ## `agent.pause` tem nome PRÓPRIO, e isso não é preciosismo
 *
 * Daria para pausar mandando `ticket.assigned`, que o agente já mapeia — sem
 * tocar no repositório dele. Seria uma mentira cara: o `/evento` grava CADA
 * evento num registro de auditoria, e é nele que se olha para responder "por
 * que o lead X não pausou?". Um `ticket.assigned` que nunca foi uma atribuição
 * envenena justamente a ferramenta de diagnóstico.
 *
 * Os outros eventos do CRM são **fatos** ("alguém assumiu", "encerrou") de que
 * a pausa é consequência. Estes dois são a **intenção**, dita com todas as
 * letras por quem montou a automação. `acaoPorEvento` no agente ganhou as duas
 * linhas que os reconhecem.
 *
 * ## A coluna vai junto, e não é decoração
 *
 * `toStep` é o campo que o agente já lê. Com ele, `motivoPausa` vira
 * `"crm-coluna"` e — na RETOMADA — dispara a importação da fala do atendente.
 * Sem ele o bot volta cego, que é o caso Wellington acima.
 *
 * A **lista** de colunas do painel do agente (`crm-pausa-colunas`) continua
 * valendo só para o CRM legado: aqui quem decide é a ação da automação, e
 * consultar a lista também daria **duas configurações para a mesma coisa**
 * (decisão do Fabio, 2026-08-31).
 *
 * ## Detalhes que não são preferência
 *
 * - **`numero` no payload, como STRING.** O `/evento` resolve o telefone em três
 *   degraus — payload, cache, e por fim `GET /ticket?uuid` na API do CRM. O
 *   terceiro é o único que depende da rede, e é o do incidente de **31/07**
 *   (Claudio/iC Store): a chamada bateu num 502, o evento morreu, o lead nunca
 *   travou e o follow-up cutucou três vezes por cima do atendente. O agente
 *   procura uma chave que case com
 *   `/(phone|telefone|numero|celular|whats|msisdn|number|mobile)/i` cujo valor
 *   seja **string** com 8+ dígitos; `ticketId` é número e não entra. Um segundo
 *   campo casando entregaria o valor errado — a busca fica com o primeiro.
 * - **Por CONEXÃO.** O `whatsappId` vai ao `DispatchAutomationWebhook`, que
 *   entrega aos webhooks daquela conexão mais os globais. A Ritech tem duas
 *   conexões e dois agentes: mandar para o errado cala um contato que não é dele.
 * - **Sem webhook naquela conexão, a ação avisa alto.** O
 *   `DispatchAutomationWebhook` sai calado quando não há destino; aqui isso
 *   viraria "o card se moveu e o robô continua respondendo" sem rastro — o pior
 *   desfecho para quem montou uma coluna chamada "Pausar IA".
 * - **Contato sem número não vira evento**: o agente cairia no degrau frágil.
 * - **NUNCA lança.** Roda no meio da fila de ações da automação.
 */

/**
 * `followup` (2026-10-30): liga a cadência de follow-up do agente NAQUELE
 * contato — a mesma `ativarFollowupPorColuna` que o CRM antigo ligava pelo
 * evento de coluna (Smart Pro, 22/10). Tira a pausa e agenda a 1ª cutucada; as
 * etapas, intervalos e textos são os da aba Follow-up do painel do agente, e o
 * follow-up desligado lá faz o agente ignorar o evento (fica no log dele).
 */
export type AcaoDoAgente = "pausar" | "retomar" | "followup" | "ligar";

/** Os nomes que o `acaoPorEvento` do agente reconhece. */
export const EVENTO_POR_ACAO: Record<AcaoDoAgente, string> = {
  pausar: "agent.pause",
  retomar: "agent.resume",
  followup: "agent.followup",
  // Passo "📞 Ligação (IA)" de um funil (2026-11-24): o agente telefona UMA vez e devolve o resultado em
  // POST /api/funnel-runs/resultado-ligacao. NÃO é retomada (não entra em EVENTOS_QUE_RETOMAM_O_AGENTE).
  ligar: "agent.call"
};

interface Request {
  ticketId: number;
  companyId: number;
  acao: AcaoDoAgente;
  /** Nome da automação, só para o log dizer de onde veio. */
  automacao?: string | null;
  /** Coluna de destino: vai como `toStep` e habilita a importação da fala. */
  coluna?: string | null;
  /**
   * Etiqueta de pausa que originou a ordem ("IA Desligada"): vai como `etiqueta`. O agente trata
   * a pausa como a de coluna — nem a retomada de orçamento dele (30 min) nem o fechamento a soltam.
   */
  etiqueta?: string | null;
  /**
   * Campos a mais no evento (o `agent.call` leva `objetivo`, `funnelRunId`, `stepId`). Vão DEPOIS do `numero`:
   * o agente pega o primeiro campo com cara de telefone, então nada aqui pode ter esse nome.
   */
  extra?: Record<string, string | number | null>;
}

interface Resultado {
  /** O evento saiu para os webhooks da conexão? */
  despachado: boolean;
  /** Por que não saiu. */
  motivo?: string;
}

const ControlarAgenteDeIaService = async ({
  ticketId,
  companyId,
  acao,
  automacao = null,
  coluna = null,
  etiqueta = null,
  extra = {}
}: Request): Promise<Resultado> => {
  const origem = `automação "${automacao ?? "?"}"${
    coluna ? ` (coluna ${coluna})` : ""
  }`;

  try {
    const ticket = await Ticket.findOne({
      where: { id: ticketId, companyId },
      attributes: ["id", "uuid", "whatsappId", "status"],
      include: [{ model: Contact, as: "contact", attributes: ["id", "number"] }]
    });

    if (!ticket) {
      return { despachado: false, motivo: "atendimento não encontrado" };
    }

    /*
     * Atendimento ACEITO (`open`, aba Equipe) não devolve o robô. Quem aceitou
     * está na conversa, e retomar ali põe o agente respondendo por cima dela —
     * e às vezes mandando o card ao Suporte, o que tirava o atendimento de quem
     * aceitou. Caso IBTECH, ticket 216721 (29/10): a atendente aceitou, moveu o
     * card para "3 - AGUARDANDO CLIENTE", a automação da coluna mandou
     * `agent.resume` e o agente pediu o CPF 52 s depois. Medido em 7 dias:
     * ~1.100 retomadas por automação em atendimento já aceito, em 26 empresas.
     *
     * Vale para todo "retomar" que passa por aqui: a ação da automação, a saída
     * de coluna que trava o agente e a etiqueta de pausa removida. O agente
     * volta ao DEVOLVER para a fila ou FINALIZAR (`ticket.returned` /
     * `ticket.closed`), que não passam por este serviço.
     */
    if (acao === "retomar" && ticket.status === "open") {
      logger.info(
        `[agenteIA] retomar ignorado: ticket ${ticketId} (empresa ${companyId}) está aceito pela equipe — ${origem}`
      );
      return {
        despachado: false,
        motivo:
          "atendimento aceito pela equipe: o agente só volta ao devolver para a fila ou finalizar"
      };
    }

    const numero = (ticket as any).contact?.number;
    if (!numero) {
      logger.warn(
        `[agenteIA] ${acao}: ticket ${ticketId} (empresa ${companyId}) sem número de contato — ${origem}`
      );
      return { despachado: false, motivo: "contato sem número" };
    }

    const destinos = await webhooksParaAConexao(companyId, ticket.whatsappId);
    if (!destinos.length) {
      logger.warn(
        `[agenteIA] ${acao}: nenhum webhook de agente na conexão ${ticket.whatsappId} ` +
          `(empresa ${companyId}, ticket ${ticketId}) — ${origem}`
      );
      return { despachado: false, motivo: "nenhum agente configurado nesta conexão" };
    }

    const envio = await DispatchAutomationWebhook(
      companyId,
      {
        event: EVENTO_POR_ACAO[acao],
        // Primeiro campo de propósito: é ele que o agente procura.
        numero: String(numero),
        toStep: coluna || null,
        ...(etiqueta ? { etiqueta } : {}),
        ticketId: ticket.id,
        uuid: ticket.uuid,
        companyId,
        ...extra
      },
      ticket.whatsappId
    );

    /*
     * A coluna segurou a retomada — e a gaveta de execuções precisa dizer
     * ISSO, não "nenhum agente configurado". São diagnósticos opostos: um pede
     * que alguém cadastre o webhook, o outro é a configuração funcionando
     * exatamente como foi pedida. Quem abre a gaveta está atrás de "por que o
     * robô não voltou?", e a resposta errada manda procurar no lugar errado.
     */
    if (envio?.bloqueadoPelaColuna) {
      logger.info(
        `[agenteIA] ${acao} segurado pela coluna — ticket ${ticketId}, empresa ${companyId} — ${origem}`
      );
      return {
        despachado: false,
        motivo: "a coluna mantém o agente pausado"
      };
    }

    logger.info(
      `[agenteIA] ${acao} despachado (${EVENTO_POR_ACAO[acao]}) para ${destinos.length} destino(s) ` +
        `— ticket ${ticketId}, empresa ${companyId} — ${origem}`
    );

    return { despachado: true };
  } catch (erro: any) {
    logger.warn(
      `[agenteIA] ${acao} falhou no ticket ${ticketId} (empresa ${companyId}): ${erro?.message ||
        erro}`
    );
    return { despachado: false, motivo: "erro inesperado" };
  }
};

export default ControlarAgenteDeIaService;
