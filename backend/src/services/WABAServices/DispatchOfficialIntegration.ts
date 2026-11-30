import axios from "axios";
import { empresaEstaPausada } from "../../helpers/empresaPausada";
import postComNovaTentativa from "../../helpers/postComNovaTentativa";
import * as Sentry from "@sentry/node";
import QueueIntegrations from "../../models/QueueIntegrations";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { etiquetaQueTravaOAgente } from "../TicketServices/AgenteTravadoPelaColunaService";

interface DispatchMessage {
  id?: string;
  body: string;
  fromMe: boolean;
  mediaType?: string;
  mediaUrl?: string;
  /**
   * Quem mandou (`helpers/autorDaMensagem`): "user" | "phone" | "ai" | "system".
   * Vai ao agente porque o `fromMe` sozinho não separa o atendente da automação
   * do Kanban — e o agente se pausava achando que um humano tinha assumido
   * (Infolan 03/10/2026: template "Não compareceu", o lead respondeu e ficou
   * 3 h sem resposta; 81 leads em 14 dias, 9 empresas).
   */
  origin?: string | null;
  userId?: number | null;
}

interface DispatchParams {
  whatsapp: Whatsapp;
  ticket: Ticket;
  contact?: Contact;
  message: DispatchMessage;
  /** payload bruto recebido da Meta (apenas para mensagens recebidas) */
  raw?: any;
  /**
   * Origem da mensagem. "smb_app" = o atendente respondeu pelo app WhatsApp
   * Business no celular (echo de Coexistência); o agente de IA usa isso para
   * saber que um humano assumiu a conversa fora do CRM.
   */
  source?: "crm" | "smb_app";
  /**
   * Nome do canal no payload que vai ao agente. O Instagram nativo reusa este
   * dispatcher em vez de ter o próprio: a regra de qual integração disparar e
   * a normalização do mediaUrl abaixo são as mesmas, e duas cópias divergiriam
   * justamente no que é silencioso.
   */
  channel?: string;
  /**
   * Nome de exibição do perfil (só o Instagram tem). O contato do Instagram é
   * gravado pelo `@usuário` — é o que identifica a pessoa na lista do CRM —, e
   * o nome ("Fabiana Silva") se perdia. O agente de IA precisa dele para
   * chamar o lead pelo nome sem perguntar. Vai em `contact.profileName`.
   */
  profileName?: string | null;
  /**
   * A mensagem que o cliente CITOU (respondeu em cima). O `raw` só traz o
   * wamid dela em `context.id`, e o agente não guarda wamid nenhum — recebia
   * "Aqui" respondendo à opção "segunda, 05/10 às 10:00" e não tinha como
   * saber qual opção era (Destaque-se, lead 8646-0106, 02/10: três "Aqui"
   * seguidos e a IA reoferecendo os mesmos horários). Vai em `quoted`.
   */
  quoted?: { body: string; fromMe: boolean } | null;
}

/**
 * Encaminha mensagens do canal oficial (recebidas e enviadas) para a integração
 * n8n/webhook associada à conexão (whatsapp.integrationId) ou ao ticket.
 *
 * O fluxo do Baileys faz isso via `handleMessageIntegration`; o canal oficial
 * (Meta Cloud API) não passa por aquele listener, então replicamos aqui o
 * disparo para integrações do tipo "n8n"/"webhook". É best-effort: qualquer
 * erro é apenas logado e não interrompe o envio/recebimento da mensagem.
 */
const DispatchOfficialIntegration = async ({
  whatsapp,
  ticket,
  contact,
  message,
  raw,
  source = "crm",
  channel = "official",
  profileName,
  quoted
}: DispatchParams): Promise<void> => {
  try {
    const integrationId =
      (ticket && (ticket as any).integrationId) ||
      (whatsapp && (whatsapp as any).integrationId) ||
      null;

    if (!integrationId) return;

    // Empresa pausada: o agente de IA não recebe nada (a mensagem continua
    // gravada no CRM; só não vai para o agente responder).
    if (await empresaEstaPausada(whatsapp?.companyId ?? (ticket as any)?.companyId)) return;

    const integration = await QueueIntegrations.findByPk(integrationId);
    if (!integration) return;
    if (integration.type !== "n8n" && integration.type !== "webhook") return;
    if (!integration.urlN8N) return;

    const resolvedContact = contact || ticket?.contact;

    /*
     * `mediaUrl` tem de sair daqui como URL BAIXÁVEL.
     *
     * Os três pontos que chamam este dispatcher passam apenas o nome do arquivo
     * (`path.basename` no envio, o nome salvo por `downloadAndStoreMedia` no
     * recebimento). O agente recebia "1785782597504_midia.jpg" e não tinha como
     * buscar o arquivo — o canal uazapi sempre mandou a URL completa, então o
     * agente foi feito esperando URL. Foi assim que uma conversa do canal
     * oficial travou logo depois de uma imagem em 2026-08-03.
     *
     * A normalização fica aqui, e não em cada chamada, para não depender de
     * três lugares lembrarem da mesma regra.
     */
    const mediaUrl = message.mediaUrl
      ? /^https?:\/\//i.test(message.mediaUrl)
        ? message.mediaUrl
        : `${process.env.BACKEND_URL}/public/${message.mediaUrl}`
      : undefined;

    // Etiqueta/coluna que mantém o agente pausado: vai em toda mensagem do CLIENTE para o
    // agente se repausar mesmo se o agent.pause se perdeu (2026-11-30).
    const agenteTravado = message.fromMe
      ? null
      : await etiquetaQueTravaOAgente(whatsapp?.companyId, ticket?.id);

    const payload = {
      channel,
      companyId: whatsapp.companyId,
      whatsappId: whatsapp.id,
      ticketId: ticket?.id,
      fromMe: message.fromMe,
      source,
      ...(message.origin ? { origin: message.origin } : {}),
      type:
        message.mediaType && message.mediaType !== "conversation"
          ? message.mediaType
          : "text",
      body: message.body,
      messageId: message.id,
      mediaUrl,
      contact: resolvedContact
        ? {
            name: resolvedContact.name,
            number: resolvedContact.number,
            ...(profileName ? { profileName } : {})
          }
        : undefined,
      ...(quoted ? { quoted: { body: quoted.body, fromMe: quoted.fromMe } } : {}),
      ...(agenteTravado ? { agenteTravado } : {}),
      raw
    };

    await postComNovaTentativa(
      integration.urlN8N,
      payload,
      { headers: { "Content-Type": "application/json" }, timeout: 15000 },
      `Mensagem ao agente (oficial, conexão ${whatsapp.id})`
    );
  } catch (err) {
    Sentry.captureException(err);
    logger.error(`DispatchOfficialIntegration error: ${err}`);
  }
};

export default DispatchOfficialIntegration;
