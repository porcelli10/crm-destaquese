import Ticket from "../../models/Ticket";
import UpdateTicketService from "./UpdateTicketService";
import DispatchTicketAcceptedWebhook from "./DispatchTicketAcceptedWebhook";
import { logger } from "../../utils/logger";
import EmitTicketUpdate from "./EmitTicketUpdate";
import RegistrarEventoDoTicketService from "../TicketEventServices/RegistrarEventoDoTicketService";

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
    /*
     * 2026-10-17: aberto SEM dono (o agente de IA atendendo) e alguém
     * respondeu pelo aparelho — o card ganha o carimbo "Assumido no WA"
     * (`acceptedVia: phone`) e a linha do tempo o "aceito pelo celular". Não
     * há quem creditar: o eco não diz quem digitou. Uma vez só por ticket.
     * O `ticket.accepted` que pausa a IA já sai por quem chamou, em todo eco.
     */
    if (!ticket.userId && !ticket.acceptedVia) {
      try {
        await ticket.update({ acceptedVia: "phone" }, { silent: true });
        RegistrarEventoDoTicketService({
          ticketId: ticket.id,
          companyId,
          type: "accepted",
          userId: null,
          payload: { userName: null, via: "phone" }
        });
        await EmitTicketUpdate(ticket.id, companyId);
        logger.info(
          `${canal}: ticket ${ticket.id} já aberto e sem dono — carimbado "Assumido no WA"`
        );
      } catch (err: any) {
        logger.warn(
          `${canal}: não consegui carimbar o ticket ${ticket.id} como assumido no WA: ${err?.message}`
        );
      }
    }
    return;
  }
  const anterior = ticket.status;

  await UpdateTicketService({
    ticketData: { status: "open" },
    ticketId: ticket.id,
    companyId,
    // O eco não diz QUEM respondeu — só que foi pelo aparelho. É o que a linha
    // do tempo escreve: "Atendimento aceito pelo celular", em vez de um aceite
    // anônimo que ninguém consegue explicar depois.
    actionOrigin: "phone"
  });

  await ticket.reload();

  if (ticket.status === "open") {
    // O `ticket.accepted` — o evento que PAUSA o agente de IA — só é disparado
    // pelo UpdateTicketService na transição exata `pending -> open`. Ao tirar o
    // guard de status, `closed -> open` passou a ser alcançável (resposta pelo
    // celular numa conversa já encerrada) e cairia fora daquele if: o ticket
    // abriria e o agente continuaria ativo com um humano respondendo.
    //
    // Aqui só completamos o que faltou. Em `pending -> open` não repetimos o
    // disparo — quem manda continua sendo o UpdateTicketService.
    // `closed -> open` o UpdateTicketService passou a cobrir (12/11): não repete.
    if (anterior !== "pending" && anterior !== "closed") {
      await DispatchTicketAcceptedWebhook(ticket, companyId);
      logger.info(
        `${canal}: ticket.accepted disparado para o ticket ${ticket.id} (${anterior} -> open, transição que o UpdateTicketService não cobre)`
      );
    }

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
