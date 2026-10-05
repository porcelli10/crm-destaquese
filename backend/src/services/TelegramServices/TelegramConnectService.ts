import crypto from "crypto";
import { Op } from "sequelize";
import * as Sentry from "@sentry/node";

import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import {
  deleteWebhook,
  getMe,
  ocultarToken,
  registrarWebhook,
  setWebhook,
  urlDoWebhook
} from "./telegramApi";

export interface CredenciaisTelegram {
  telegramBotToken: string;
  telegramBotId: string;
  telegramBotUsername: string;
  telegramWebhookSecret: string;
}

/**
 * Valida o token colado pelo admin e monta as credenciais da conexão.
 *
 * Ainda NÃO registra o webhook: quem chama grava a linha primeiro, porque o
 * endereço leva o id da conexão.
 *
 * Um bot tem UM webhook. Duas conexões com o mesmo bot brigariam por ele, e a
 * última a registrar roubaria as mensagens da outra — sem erro em lugar nenhum.
 * Por isso o bot repetido é recusado, mesmo entre empresas.
 */
export const prepararCredenciais = async (
  token: string,
  whatsappIdAtual?: number
): Promise<CredenciaisTelegram> => {
  const limpo = String(token || "").trim();
  if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(limpo)) {
    throw new AppError(
      "O token do bot não parece válido. Ele tem o formato 123456789:ABC... e é entregue pelo @BotFather.",
      400
    );
  }

  let bot;
  try {
    bot = await getMe(limpo);
  } catch (err: any) {
    if (err?.errorCode === 401) {
      throw new AppError(
        "O Telegram não reconheceu este token. Confira se ele foi copiado inteiro do @BotFather.",
        400
      );
    }
    Sentry.captureException(err);
    throw new AppError(
      `Não foi possível falar com o Telegram agora: ${ocultarToken(
        String(err?.message || err)
      )}`,
      400
    );
  }

  const botId = String(bot.id);
  const emUso = await Whatsapp.findOne({
    where: {
      telegramBotId: botId,
      ...(whatsappIdAtual ? { id: { [Op.ne]: whatsappIdAtual } } : {})
    },
    attributes: ["id", "name"]
  });
  if (emUso) {
    throw new AppError(
      `O bot @${bot.username} já está ligado à conexão "${emUso.name}". Um bot só pode atender uma conexão.`,
      400
    );
  }

  return {
    telegramBotToken: limpo,
    telegramBotId: botId,
    telegramBotUsername: bot.username,
    telegramWebhookSecret: crypto.randomBytes(24).toString("hex")
  };
};

/** Registra o webhook de uma conexão já gravada; converte a falha em erro legível. */
export const registrarOuFalhar = async (whatsapp: Whatsapp): Promise<void> => {
  try {
    await registrarWebhook(whatsapp);
  } catch (err: any) {
    Sentry.captureException(err);
    throw new AppError(
      `O token é válido, mas o Telegram não aceitou o endereço de recebimento: ${ocultarToken(
        String(err?.message || err)
      )}. Confira se a variável BACKEND_URL da VPS é um endereço HTTPS público.`,
      400
    );
  }
};

/**
 * Troca de credenciais numa conexão que já existe: registra o webhook ANTES de
 * gravar, para uma falha não deixar o token novo salvo sem receber nada.
 */
export const registrarAntesDeGravar = async (
  whatsappId: number,
  cred: CredenciaisTelegram
): Promise<void> => {
  try {
    await setWebhook(
      cred.telegramBotToken,
      urlDoWebhook(whatsappId),
      cred.telegramWebhookSecret
    );
  } catch (err: any) {
    Sentry.captureException(err);
    throw new AppError(
      `O token é válido, mas o Telegram não aceitou o endereço de recebimento: ${ocultarToken(
        String(err?.message || err)
      )}`,
      400
    );
  }
};

/**
 * Desconecta: tira o webhook no Telegram e apaga o token. Sem a primeira
 * metade o Telegram continuaria tentando entregar (e falhando) para sempre; sem
 * a segunda, a conexão seguiria com o poder de enviar. Best-effort no
 * Telegram — token já revogado não pode impedir a desconexão local.
 */
export const desconectarTelegram = async (whatsapp: Whatsapp): Promise<void> => {
  if (whatsapp.telegramBotToken) {
    try {
      await deleteWebhook(whatsapp.telegramBotToken);
    } catch (err: any) {
      logger.warn(
        `Telegram: falha ao remover o webhook da conexão ${whatsapp.id} — seguindo com a desconexão local: ${ocultarToken(
          String(err?.message || err)
        )}`
      );
    }
  }
  await whatsapp.update({
    status: "DISCONNECTED",
    telegramBotToken: null,
    telegramWebhookSecret: null,
    telegramBusinessConnectionId: null,
    telegramBusinessUserId: null,
    telegramBusinessUsername: null
  });
};
