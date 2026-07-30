import Ticket from "../../models/Ticket";
import UpdateTicketService from "./UpdateTicketService";
import { logger } from "../../utils/logger";

/**
 * Resposta enviada pelo celular: leva o ticket para "Atendendo".
 *
 * Espelha o disparo que pausa o agente de IA. Aquele roda em TODA mensagem
 * vinda do aparelho, sem olhar o status do ticket; o aceite olhava só
 * `pending`. Quando o ticket estava em qualquer outro estado, a IA pausava mas
 * a conversa continuava parada em Aguardando/Suporte — que é exatamente como o
 * problema aparecia na tela: "pausou, mas não foi para Atendendo".
 *
 * Também confere o resultado no banco em vez de confiar no retorno: o
 * `UpdateTicketService` engole erros no catch e devolve `undefined`, então
 * "chamei" nunca foi o mesmo que "mudou".
 *
 * Quem chama é responsável por garantir que a mensagem é mesmo do aparelho e
 * não eco de um envio nosso — cada canal tem seu próprio discriminador
 * (`smb_message_echoes` na Coexistência, `alreadyPersisted` no uazapi,
 * `isOutbound` no iaSolution). Aceitar em cima do próprio envio da IA faria o
 * agente se pausar sozinho.
 */
const AcceptTicketFromPhoneReply = async (
  ticket: Ticket,
  companyId: number,
  canal: string
): Promise<void> => {
  if (ticket.status === "open") {
    return;
  }

  const anterior = ticket.status;

  await UpdateTicketService({
    ticketData: { status: "open" },
    ticketId: ticket.id,
    companyId
  });

  await ticket.reload();

  if (ticket.status === "open") {
    logger.info(
      `${canal}: ticket ${ticket.id} aceito pela resposta no celular (${anterior} -> open)`
    );
  } else {
    logger.error(
      `${canal}: ticket ${ticket.id} NÃO foi para atendimento apesar da resposta no celular — status "${ticket.status}" (era "${anterior}")`
    );
  }
};

export default AcceptTicketFromPhoneReply;
