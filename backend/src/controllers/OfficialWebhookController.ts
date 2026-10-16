import { Request, Response } from "express";
import Whatsapp from "../models/Whatsapp";
import HandleOfficialWebhook from "../services/WABAServices/HandleOfficialWebhook";
import HandleInstagramWebhook from "../services/InstagramServices/HandleInstagramWebhook";
import HandleMessengerWebhook from "../services/MessengerServices/HandleMessengerWebhook";
import HandleAccountUpdate from "../services/WABAServices/HandleAccountUpdate";
import HandleHistorySync, {
  HandleSmbAppStateSync
} from "../services/WABAServices/HandleHistorySync";
import VerifyMetaSignature from "../helpers/VerifyMetaSignature";
import emFilaPorChave from "../helpers/filaPorChave";
import retentarSeBancoCair from "../helpers/retentarSeBancoCair";
import { logger } from "../utils/logger";

/**
 * Callback URL única do nosso app na Meta (/webhooks).
 *
 * A Meta manda TUDO que o app assina para o mesmo endereço, e distingue a
 * origem pelo `body.object`. Por isso o Instagram entra aqui e não numa rota
 * própria: um segundo endereço exigiria um segundo app.
 *
 *   whatsapp_business_account → Cloud API do WhatsApp (+ Coexistência)
 *   instagram                 → Instagram Direct
 */

/**
 * Verificação do webhook (GET) exigida pela Meta ao configurar a Callback URL.
 * Aceita o VERIFY_TOKEN global (.env) ou o token configurado em qualquer
 * conexão oficial.
 */
export const index = async (req: Request, res: Response): Promise<Response> => {
  // Sem default público: se VERIFY_TOKEN não estiver setado, o token global
  // simplesmente não é aceito (fail-closed); tokens por conexão continuam válidos.
  const VERIFY_TOKEN = process.env.VERIFY_TOKEN;

  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (mode === "subscribe" && token) {
    let valid = Boolean(VERIFY_TOKEN) && token === VERIFY_TOKEN;

    if (!valid) {
      const found = await Whatsapp.findOne({
        where: { officialVerifyToken: token as string }
      });
      valid = !!found;
    }

    if (valid) {
      return res.status(200).send(challenge);
    }
  }

  return res.status(403).json({ message: "Forbidden" });
};

/**
 * Recebimento de eventos (POST). Trata o canal oficial do WhatsApp
 * (whatsapp_business_account) e o Instagram Direct (instagram).
 */
export const webHook = async (
  req: Request,
  res: Response
): Promise<Response> => {
  try {
    const { body } = req;

    /*
     * Assinatura da Meta. Entra em modo OBSERVAÇÃO: assinatura que não confere
     * só vai para o log, e o evento segue. Só recusa com
     * META_WEBHOOK_SIGNATURE=enforce — ligar depois de confirmar no log que os
     * eventos reais (WhatsApp, Coexistência e Instagram) chegam como "valida",
     * senão um segredo errado derruba o recebimento de todos os clientes.
     */
    const assinatura = VerifyMetaSignature(
      (req as any).rawBody,
      req.headers["x-hub-signature-256"] as string | undefined,
      [process.env.FACEBOOK_APP_SECRET, process.env.INSTAGRAM_APP_SECRET]
    );
    if (assinatura === "invalida") {
      logger.warn(
        `Webhook da Meta: assinatura NÃO confere (object "${body?.object}", ip ${req.ip})`
      );
      if (process.env.META_WEBHOOK_SIGNATURE === "enforce") {
        return res.status(403).json({ message: "Forbidden" });
      }
    }

    if (body.object === "whatsapp_business_account") {
      // Responde rápido à Meta e processa de forma assíncrona
      if (Array.isArray(body.entry)) {
        body.entry.forEach((entry: any) => {
          entry.changes?.forEach((change: any) => {
            // "messages": fluxo normal da Cloud API (recebidas + status).
            // "smb_message_echoes": Coexistência — mensagens que o atendente
            // enviou pelo app WhatsApp Business no celular.
            if (
              (change.field === "messages" ||
                change.field === "smb_message_echoes") &&
              change.value
            ) {
              if (change.field === "smb_message_echoes") {
                logger.info(
                  `Webhook oficial: field "smb_message_echoes" recebido (Coexistência)`
                );
              }
              /*
               * Uma fila por CONTATO: as mensagens de um mesmo contato são
               * processadas uma de cada vez. Em paralelo, duas mensagens
               * seguidas de um lead novo criavam contato e atendimento ao
               * mesmo tempo e a segunda se perdia — ver `filaPorChave`.
               * Sem contato no payload (só status de entrega), vai direto.
               */
              const v = change.value;
              const contato =
                v.messages?.[0]?.from || v.message_echoes?.[0]?.to || null;
              // Dentro da fila do contato: enquanto espera o banco voltar, as
              // mensagens seguintes dele aguardam atrás, e a ordem se mantém.
              const processar = () =>
                retentarSeBancoCair("HandleOfficialWebhook", () =>
                  HandleOfficialWebhook(change.value, change.field)
                );
              (contato
                ? emFilaPorChave(
                    `oficial:${v.metadata?.phone_number_id}:${contato}`,
                    processar
                  )
                : processar()
              ).catch(err =>
                logger.error(`HandleOfficialWebhook error: ${err}`)
              );
            } else if (change.field === "history" && change.value) {
              // Importação do histórico do app (Coexistência). Um único
              // payload pode descrever milhares de mensagens — por isso ele
              // roda fora da requisição, como os demais.
              HandleHistorySync(change.value).catch(err =>
                logger.error(`HandleHistorySync error: ${err}`)
              );
            } else if (change.field === "smb_app_state_sync" && change.value) {
              HandleSmbAppStateSync(change.value).catch(err =>
                logger.error(`HandleSmbAppStateSync error: ${err}`)
              );
            } else if (change.field === "account_update") {
              /*
               * Cliente em Coexistência que troca de celular ou reinstala o
               * WhatsApp Business é offboarded pela Meta — a conexão para de
               * funcionar e nada avisava. O `entry.id` é a WABA, não o número:
               * por isso este é o único handler que recebe a entry além do
               * value. Ver `HandleAccountUpdate`.
               */
              HandleAccountUpdate(entry.id, change.value || {}).catch(err =>
                logger.error(`HandleAccountUpdate error: ${err}`)
              );
            } else if (change.field) {
              // info (não debug): o logger roda em nível info em produção, e
              // saber qual field a Meta está mandando é essencial para
              // diagnosticar Coexistência.
              logger.info(
                `Webhook oficial: field "${change.field}" recebido e não tratado`
              );
            }
          });
        });
      }

      return res.status(200).json({ message: "EVENT_RECEIVED" });
    }

    // Instagram Direct. A estrutura é a do Messenger Platform (entry[].messaging),
    // não a da Cloud API (entry[].changes) — por isso a entry inteira vai para o
    // handler, em vez de um `change.value`.
    if (body.object === "instagram") {
      if (Array.isArray(body.entry)) {
        body.entry.forEach((entry: any) => {
          HandleInstagramWebhook(entry).catch(err =>
            logger.error(`HandleInstagramWebhook error: ${err}`)
          );
        });
      }

      return res.status(200).json({ message: "EVENT_RECEIVED" });
    }

    // Messenger (Página do Facebook). Mesma estrutura do Instagram:
    // entry[].messaging, não entry[].changes.
    if (body.object === "page") {
      if (Array.isArray(body.entry)) {
        body.entry.forEach((entry: any) => {
          HandleMessengerWebhook(entry).catch(err =>
            logger.error(`HandleMessengerWebhook error: ${err}`)
          );
        });
      }

      return res.status(200).json({ message: "EVENT_RECEIVED" });
    }

    logger.info(`Webhook da Meta: object "${body.object}" não tratado`);
    return res.status(404).json({ message: body });
  } catch (error) {
    logger.error(`OfficialWebhookController error: ${error}`);
    return res.status(200).json({ message: "EVENT_RECEIVED" });
  }
};
