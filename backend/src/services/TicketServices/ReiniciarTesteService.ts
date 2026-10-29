import axios from "axios";
import { Op } from "sequelize";
import Ticket from "../../models/Ticket";
import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";
import ShowTicketService from "./ShowTicketService";
import DeleteTicketService from "./DeleteTicketService";
import ListAutomationWebhooksService from "../AutomationWebhookServices/ListAutomationWebhooksService";
import { derivarUrlDoAgente, ocultarSegredo } from "../../helpers/urlDoAgente";

export interface ResultadoDoReinicio {
  /** Quantos atendimentos deste contato foram apagados. */
  ticketsApagados: number;
  /** Os ids apagados, para o socket avisar as telas abertas. */
  ticketIds: number[];
  /** O agente de IA foi zerado? `false` = a empresa não tem agente ligado. */
  agenteZerado: boolean;
}

/**
 * "Testar como cliente novo" (menu ⋮ do atendimento, 2026-10-29).
 *
 * O dono da loja testa a IA pelo PRÓPRIO número — e o número dele já tem
 * ticket, fila e histórico. Com isso a saudação da fila não sai (ela só dispara
 * em ticket SEM fila, o `verifyQueue`) e o agente continua a conversa antiga
 * em vez de abrir como lead novo. O cliente conclui que "a mensagem inicial não
 * veio" e que a IA "não apresenta a loja".
 *
 * Zerar só um dos lados não resolve: o CRM reabriria o ticket antigo com a fila
 * de antes, e o agente lembraria do nome, do agendamento e do orçamento. Por
 * isso a ação faz os DOIS:
 *
 * 1. Manda o agente zerar a conversa deste número (`.../api/crm/<cliente>/resetar`,
 *    o mesmo reset do painel do agente: chats, ficha, nome, agendamento, contador).
 *    O endereço é derivado do webhook de automação, como a ficha — nada a
 *    configurar nas empresas já ligadas.
 * 2. Apaga TODOS os atendimentos deste contato na empresa (não só o aberto):
 *    o `FindOrCreateTicketService` reaproveita ticket fechado do contato, e um
 *    sobrevivente voltaria com o histórico na tela.
 *
 * O agente vai PRIMEIRO. Se ele recusar, nada é apagado e o erro vai para a
 * tela: um reset pela metade (CRM limpo, agente com memória) é exatamente o
 * sintoma que o botão existe para acabar. Empresa sem agente ligado só limpa o
 * CRM e diz isso no retorno.
 */
const ReiniciarTesteService = async (
  ticketId: string | number,
  companyId: number
): Promise<ResultadoDoReinicio> => {
  const ticket = await ShowTicketService(ticketId, companyId);
  const contato = ticket.contact;
  if (!contato) throw new AppError("ERR_NO_CONTACT_FOUND", 404);
  if (ticket.isGroup) throw new AppError("ERR_REINICIAR_GRUPO", 400);

  const cadastrados = await ListAutomationWebhooksService(companyId);
  const urlDoReset = derivarUrlDoAgente(
    cadastrados.map(w => w.url),
    "resetar"
  );

  let agenteZerado = false;
  if (urlDoReset) {
    try {
      const { data } = await axios.post(
        urlDoReset,
        { numero: contato.number },
        { timeout: 20000 }
      );
      if (!data?.ok) {
        throw new Error(data?.erro || "resposta sem ok");
      }
      agenteZerado = true;
    } catch (err: any) {
      logger.error(
        `Reiniciar teste: o agente recusou o reset do ${contato.number} em ` +
          `${ocultarSegredo(urlDoReset)}: ${err?.message || err}`
      );
      throw new AppError("ERR_AGENTE_NAO_RESETOU", 502);
    }
  }

  const tickets = await Ticket.findAll({
    where: { contactId: contato.id, companyId, isGroup: { [Op.not]: true } },
    attributes: ["id"]
  });
  const ticketIds: number[] = [];
  for (const t of tickets) {
    await DeleteTicketService(String(t.id));
    ticketIds.push(t.id);
  }

  logger.info(
    `Reiniciar teste: contato ${contato.number} (company ${companyId}) — ` +
      `${ticketIds.length} atendimento(s) apagado(s), agente ${
        agenteZerado ? "zerado" : "não configurado"
      }`
  );

  return { ticketsApagados: ticketIds.length, ticketIds, agenteZerado };
};

export default ReiniciarTesteService;
