import axios from "axios";
import { empresaEstaPausada } from "../../helpers/empresaPausada";
import postComNovaTentativa from "../../helpers/postComNovaTentativa";
import * as Sentry from "@sentry/node";
import QueueIntegrations from "../../models/QueueIntegrations";
import Whatsapp from "../../models/Whatsapp";
import Ticket from "../../models/Ticket";
import { logger } from "../../utils/logger";
import { etiquetaQueTravaOAgente } from "../TicketServices/AgenteTravadoPelaColunaService";

interface Params {
  whatsapp: Whatsapp;
  // Opcional: mensagens ENVIADAS (fromMe) são encaminhadas sem criar ticket no
  // CRM, então podem não ter ticket associado.
  ticket?: Ticket;
  contact: { name: string; number: string };
  message: {
    id: string;
    body: string;
    fromMe: boolean;
    mediaType: string; // "conversation" | image | video | audio | application
    fileName?: string; // nome do arquivo salvo em public/ (quando for mídia)
  };
  raw: any; // objeto `message` cru do uazapi
}

/**
 * Encaminha uma mensagem do canal uazapi (RECEBIDA ou ENVIADA/fromMe) para a
 * integração externa (agente) configurada na conexão. Espelha
 * DispatchOfficialIntegration, mas com channel "uazapi" e mediaUrl como URL
 * PÚBLICA completa (o agente baixa dela). O tratamento por `fromMe` é feito
 * pelo próprio agente.
 */
const DispatchUazapiIntegration = async ({
  whatsapp,
  ticket,
  contact,
  message,
  raw
}: Params): Promise<void> => {
  try {
    const integrationId =
      ticket?.integrationId || whatsapp?.integrationId || null;
    if (!integrationId) return;

    // Empresa pausada: o agente de IA não recebe nada (a mensagem continua
    // gravada no CRM; só não vai para o agente responder).
    if (await empresaEstaPausada(whatsapp?.companyId ?? (ticket as any)?.companyId)) return;

    const integration = await QueueIntegrations.findByPk(integrationId);
    if (!integration) return;
    if (integration.type !== "n8n" && integration.type !== "webhook") return;
    if (!integration.urlN8N) return;

    // URL pública do arquivo já salvo pelo handler na pasta public (a mesma que o
    // uazapi baixa no envio de mídia). O agente baixa dela sem auth.
    const mediaUrl = message.fileName
      ? `${process.env.BACKEND_URL}/public/${message.fileName}`
      : undefined;

    // Etiqueta/coluna que mantém o agente pausado: vai em toda mensagem do CLIENTE para o
    // agente se repausar mesmo se o agent.pause se perdeu (2026-11-30).
    const agenteTravado = message.fromMe
      ? null
      : await etiquetaQueTravaOAgente(whatsapp?.companyId, ticket?.id);

    const payload = {
      channel: "uazapi",
      companyId: whatsapp.companyId,
      whatsappId: whatsapp.id,
      ticketId: ticket?.id,
      fromMe: message.fromMe,
      type:
        message.mediaType && message.mediaType !== "conversation"
          ? message.mediaType
          : "text",
      body: message.body || "",
      messageId: message.id,
      mediaUrl,
      contact: { name: contact.name, number: contact.number },
      ...(agenteTravado ? { agenteTravado } : {}),
      raw
    };

    await postComNovaTentativa(
      integration.urlN8N,
      payload,
      { headers: { "Content-Type": "application/json" }, timeout: 15000 },
      "Mensagem ao agente (uazapi)"
    );
  } catch (err) {
    Sentry.captureException(err);
    logger.error(`DispatchUazapiIntegration error: ${err}`);
  }
};

export default DispatchUazapiIntegration;
