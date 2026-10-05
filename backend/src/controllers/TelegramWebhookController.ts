import { Request, Response } from "express";
import crypto from "crypto";
import Whatsapp from "../models/Whatsapp";
import HandleTelegramWebhook from "../services/TelegramServices/HandleTelegramWebhook";
import emFilaPorChave from "../helpers/filaPorChave";
import { logger } from "../utils/logger";

const iguais = (a: string, b: string): boolean => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

/**
 * Webhook do Telegram. SEM isAuth: quem chama é o servidor do Telegram. A
 * autenticação é o `secret_token` registrado no setWebhook, que o Telegram
 * devolve no cabeçalho — um segredo por conexão, comparado em tempo constante.
 *
 * Responde 200 ANTES de processar: o Telegram reentrega o que não recebe 200 a
 * tempo, e a reentrega duplicaria a mensagem.
 */
export const receber = async (req: Request, res: Response): Promise<Response> => {
  const whatsappId = Number(req.params.whatsappId);
  if (!Number.isInteger(whatsappId)) return res.sendStatus(404);

  const whatsapp = await Whatsapp.findOne({
    where: { id: whatsappId, channel: "telegram" }
  });

  const enviado = String(req.headers["x-telegram-bot-api-secret-token"] || "");
  if (
    !whatsapp ||
    !whatsapp.telegramWebhookSecret ||
    !iguais(enviado, whatsapp.telegramWebhookSecret)
  ) {
    logger.warn(`Telegram: webhook recusado para a conexão ${whatsappId} (segredo não confere)`);
    return res.sendStatus(401);
  }

  const update = req.body;
  res.sendStatus(200);

  // Uma fila por conversa: duas mensagens seguidas de um lead novo criavam
  // contato e atendimento ao mesmo tempo (ver filaPorChave).
  const chat =
    update?.message?.chat?.id ||
    update?.business_message?.chat?.id ||
    update?.edited_message?.chat?.id ||
    update?.edited_business_message?.chat?.id ||
    update?.deleted_business_messages?.chat?.id ||
    "conexao";

  emFilaPorChave(`telegram:${whatsapp.id}:${chat}`, () =>
    HandleTelegramWebhook(whatsapp, update)
  ).catch(err => logger.error(`Telegram: erro na fila do webhook: ${err}`));

  return res;
};
