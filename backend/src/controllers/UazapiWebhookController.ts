import { Request, Response } from "express";
import HandleUazapiWebhook from "../services/UazapiServices/HandleUazapiWebhook";
import { logger } from "../utils/logger";
import emFilaPorChave from "../helpers/filaPorChave";

/**
 * Webhook do uazapi (uazapiGO). A URL cadastrada por conexão inclui o id:
 *   POST /uazapi-webhook/:whatsappId
 * Responde rápido e processa os eventos (connection / messages) em background.
 */
export const webHook = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { whatsappId } = req.params;
    const { body } = req;

    // Uma fila por conversa, pelo mesmo motivo do canal oficial — ver
    // `filaPorChave`. Evento sem conversa (conexão) vai direto.
    const mensagem = body?.message || body?.data?.message || body?.data;
    const conversa = mensagem?.chatid ? String(mensagem.chatid) : null;
    const processar = () => HandleUazapiWebhook(whatsappId, body);
    (conversa
      ? emFilaPorChave(`uazapi:${whatsappId}:${conversa}`, processar)
      : processar()
    ).catch(err => logger.error(`HandleUazapiWebhook error: ${err}`));

    return res.status(200).json({ message: "EVENT_RECEIVED" });
  } catch (error) {
    logger.error(`UazapiWebhookController error: ${error}`);
    return res.status(200).json({ message: "EVENT_RECEIVED" });
  }
};
