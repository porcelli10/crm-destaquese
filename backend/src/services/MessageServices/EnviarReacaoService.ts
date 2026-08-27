import * as Sentry from "@sentry/node";

import AppError from "../../errors/AppError";
import Message from "../../models/Message";
import MessageReaction from "../../models/MessageReaction";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Whatsapp from "../../models/Whatsapp";
import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";
import { motivoDaFalhaNoEnvio } from "../../helpers/motivoDaFalhaNoEnvio";
import { sendOfficialReaction } from "../WABAServices/whatsappOfficialApi";

interface Request {
  messageId: string;
  companyId: number;
  /** Vazio REMOVE a reação — a mesma modelagem que a Meta usa. */
  emoji: string;
}

/**
 * Reagir a uma mensagem PELO CRM.
 *
 * O caminho de entrada já existia (`AplicarReacao` cola no balão a reação que
 * chega pelo webhook, do cliente ou do celular da loja). Este é o de saída: o
 * atendente reage pelo painel e o cliente vê no WhatsApp dele.
 *
 * ## A ordem é: manda para a Meta PRIMEIRO, grava depois
 *
 * O contrário mostraria o selo na tela do atendente e o cliente nunca veria
 * nada — uma reação que só existe do nosso lado é pior do que reação nenhuma,
 * porque o atendente acredita ter sinalizado alguma coisa. Se a Meta recusar,
 * nada é gravado e o motivo vai para a tela.
 *
 * É o oposto da ordem do `GirarRoletaService`, e a diferença é o dono do
 * resultado: lá o prêmio é da pessoa que girou e o CRM é consequência; aqui o
 * ato só existe se o outro lado receber.
 */
const EnviarReacaoService = async ({
  messageId,
  companyId,
  emoji
}: Request): Promise<MessageReaction | null> => {
  const mensagem = await Message.findOne({
    // O `companyId` entra na BUSCA, nunca numa conferência depois: um id solto
    // deixaria alguém reagir dentro da conversa de outro cliente do CRM.
    where: { id: messageId, companyId },
    include: [
      {
        model: Ticket,
        as: "ticket",
        include: [{ model: Contact, as: "contact", attributes: ["number"] }]
      }
    ]
  });

  if (!mensagem) throw new AppError("ERR_MESSAGE_NOT_FOUND", 404);

  const ticket = (mensagem as any).ticket as Ticket;
  if (!ticket) throw new AppError("ERR_MESSAGE_NOT_FOUND", 404);

  /*
   * A conexão completa, com o token — o `ticket.whatsapp` do
   * `ShowTicketService` não o traz de propósito.
   */
  const whatsapp = await Whatsapp.findOne({
    where: { id: ticket.whatsappId, companyId }
  });

  if (!whatsapp) throw new AppError("ERR_NO_DEF_WAPP_FOUND", 400);

  /*
   * SÓ O CANAL OFICIAL, e isso não é preguiça.
   *
   * Reagir é um endpoint próprio da Cloud API. O `uazapi`, o `hub` e o
   * `iasolution` têm formatos próprios que não foram verificados, e o
   * Instagram não tem reação de mensagem na API dele. Fingir que funciona nos
   * outros faria o atendente clicar, ver o selo aparecer, e o cliente não
   * receber nada.
   */
  if (whatsapp.channel !== "official") {
    throw new AppError("ERR_REACTION_CHANNEL_NOT_SUPPORTED", 400);
  }

  /*
   * O id precisa ser um WAMID de verdade.
   *
   * `Messages.id` guarda o wamid no canal oficial — mas mensagem importada de
   * outro CRM ou do histórico da Coexistência pode ter id sintético, e a Meta
   * recusaria. Mesma conferência de prefixo que a citação já faz.
   */
  if (!String(mensagem.id).startsWith("wamid.")) {
    throw new AppError("ERR_REACTION_MESSAGE_NOT_ELIGIBLE", 400);
  }

  const paraOnde = (ticket as any).contact?.number;
  if (!paraOnde) throw new AppError("ERR_MESSAGE_NOT_FOUND", 404);

  const escolhido = String(emoji || "").trim();

  try {
    await sendOfficialReaction({
      whatsapp,
      to: paraOnde,
      messageWamid: String(mensagem.id),
      emoji: escolhido
    });
  } catch (err: any) {
    Sentry.captureException(err);
    logger.error(
      `[reação] falha ao enviar na mensagem ${mensagem.id}: ${
        err?.response?.data ? JSON.stringify(err.response.data) : err?.message
      }`
    );
    /*
     * O motivo vai para a TELA. A causa mais comum é a janela de 24h fechada,
     * e nela a mensagem genérica manda o atendente olhar a página de conexões
     * — o lugar errado. Mesma régua do envio de texto.
     */
    throw new AppError(motivoDaFalhaNoEnvio(err));
  }

  /*
   * Gravado só DEPOIS de a Meta aceitar, e sempre com `fromMe: true` — é a
   * bandeira que compõe a chave única `(messageId, fromMe)` e que decide de
   * que lado a bolha aparece.
   *
   * O eco da Coexistência vai chegar em seguida com esta mesma reação e cair
   * no `AplicarReacao`, que encontra esta linha e a atualiza com o mesmo
   * emoji. Idempotente por construção: não duplica e não briga.
   */
  let salva: MessageReaction | null = null;

  if (!escolhido) {
    await MessageReaction.destroy({
      where: { messageId: mensagem.id, fromMe: true }
    });
  } else {
    const atual = await MessageReaction.findOne({
      where: { messageId: mensagem.id, fromMe: true }
    });

    if (atual) {
      salva = await atual.update({ emoji: escolhido });
    } else {
      salva = await MessageReaction.create({
        messageId: mensagem.id,
        companyId,
        emoji: escolhido,
        fromMe: true
      } as any);
    }
  }

  /*
   * O mesmo aviso que o caminho de entrada emite: a mensagem com o estado
   * FINAL das reações, `action: "update"`. Assim os dois caminhos deixam a
   * tela no mesmo lugar, e quem está com a conversa aberta em outra máquina vê
   * o selo aparecer sem F5.
   */
  try {
    const reactions = await MessageReaction.findAll({
      where: { messageId: mensagem.id },
      attributes: ["id", "emoji", "fromMe"]
    });

    (mensagem as any).setDataValue("reactions", reactions);

    getIO()
      .to(mensagem.ticketId.toString())
      .emit(`company-${companyId}-appMessage`, {
        action: "update",
        message: mensagem
      });
  } catch (err) {
    // Um erro ao AVISAR não pode desfazer o que já foi enviado ao cliente.
    logger.warn(
      `[reação] enviada e gravada, mas sem socket: ${(err as any)?.message || err}`
    );
  }

  return salva;
};

export default EnviarReacaoService;
