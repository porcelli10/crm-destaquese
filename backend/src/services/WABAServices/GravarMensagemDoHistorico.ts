import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import Contact from "../../models/Contact";
import { logger } from "../../utils/logger";
import { AUTOR_CELULAR, camposDoAutor } from "../../helpers/autorDaMensagem";
import { mapStatusToAck } from "./ackOficial";
import { downloadAndStoreMedia } from "./HandleOfficialWebhook";

/** Uma mensagem como ela vem dentro de `value.history[].threads[].messages[]`. */
export interface MensagemDoHistorico {
  id: string;
  from: string;
  to?: string;
  timestamp: string;
  type: string;
  history_context?: { status?: string };
  [outros: string]: any;
}

const TIPOS_DE_MIDIA = ["image", "video", "audio", "document", "sticker"];

/**
 * A Meta entrega mídia com mais de 14 dias como `media_placeholder`: o arquivo
 * não existe mais para baixar. Guardamos o tipo como está e a tela escreve
 * "mídia não sincronizada" — em vez de inventar um corpo ou deixar um balão
 * vazio, que é indistinguível de defeito.
 */
export const MIDIA_NAO_SINCRONIZADA = "media_placeholder";

const somenteDigitos = (valor: string): string =>
  String(valor || "").replace(/\D/g, "");

/**
 * Extrai corpo e mídia de uma mensagem do histórico.
 *
 * Não reaproveita o `parseIncomingMessage` do webhook normal de propósito: lá
 * o payload de mídia sempre traz um id para baixar, e aqui ele pode vir como
 * placeholder — o formato é parecido, mas a regra é outra.
 */
export const interpretarMensagem = (
  msg: MensagemDoHistorico
): { body: string; mediaId?: string; mediaType?: string } => {
  if (msg.type === MIDIA_NAO_SINCRONIZADA) {
    return { body: "", mediaType: MIDIA_NAO_SINCRONIZADA };
  }

  if (TIPOS_DE_MIDIA.includes(msg.type)) {
    const payload = msg[msg.type] || {};
    return {
      body: payload.caption || "",
      mediaId: payload.id,
      // Figurinha é imagem para a tela, como no webhook normal.
      mediaType: msg.type === "sticker" ? "image" : msg.type
    };
  }

  switch (msg.type) {
    case "text":
      return { body: msg.text?.body || "" };
    case "button":
      return { body: msg.button?.text || "" };
    case "interactive":
      return {
        body:
          msg.interactive?.button_reply?.title ||
          msg.interactive?.list_reply?.title ||
          ""
      };
    case "location":
      return {
        body: `https://maps.google.com/maps?q=${msg.location?.latitude},${msg.location?.longitude}`
      };
    case "contacts":
      return { body: JSON.stringify(msg.contacts) };
    default:
      return { body: "" };
  }
};

interface Params {
  msg: MensagemDoHistorico;
  ticket: Ticket;
  contact: Contact;
  whatsapp: Whatsapp;
  companyId: number;
  /** Número da conexão, para saber quem enviou. */
  telefoneDaEmpresa: string;
}

/**
 * Grava UMA mensagem do histórico. Devolve `true` se gravou, `false` se pulou.
 *
 * Este é o caminho silencioso, e é o motivo de ele existir em vez de chamar o
 * `CreateMessageService`:
 *
 * - **Não emite socket.** O `CreateMessageService` emite um evento POR
 *   MENSAGEM, e a Meta avisa que um único webhook pode descrever milhares —
 *   o painel de todos os atendentes receberia a enxurrada. Quem avisa a tela é
 *   o fim da importação, uma vez só.
 * - **Não faz `upsert`.** O histórico cobre os últimos dias, que já estão no
 *   banco; um upsert sobrescreveria `ack` e `origin` de mensagem real pelo
 *   status histórico. Id que já existe é pulado.
 * - **`createdAt` é o do histórico.** O `ListMessagesService` ordena por
 *   `createdAt`; gravando com a data de hoje, seis meses de conversa apareceriam
 *   como se tivessem acontecido agora.
 */
const GravarMensagemDoHistorico = async ({
  msg,
  ticket,
  contact,
  whatsapp,
  companyId,
  telefoneDaEmpresa
}: Params): Promise<boolean> => {
  if (!msg?.id) return false;

  const jaExiste = await Message.findByPk(msg.id);
  if (jaExiste) return false;

  const fromMe = somenteDigitos(msg.from) === somenteDigitos(telefoneDaEmpresa);
  const { body, mediaId, mediaType } = interpretarMensagem(msg);

  let mediaUrl: string | undefined;
  let tipoFinal = mediaType || "conversation";

  // Mídia dos últimos 14 dias vem com id e pode ser baixada; a mais antiga
  // chega como placeholder e não existe mais do lado da Meta.
  if (mediaId) {
    const fileName = await downloadAndStoreMedia(whatsapp, mediaId);
    if (fileName) {
      mediaUrl = fileName;
    } else {
      // Falhou o download: vira placeholder em vez de balão vazio.
      tipoFinal = MIDIA_NAO_SINCRONIZADA;
    }
  }

  if (!body && !mediaUrl && tipoFinal !== MIDIA_NAO_SINCRONIZADA) {
    // Tipo que não sabemos ler e sem mídia: gravar produziria uma linha em
    // branco no meio da conversa, que lê como defeito.
    return false;
  }

  const quando = new Date(Number(msg.timestamp) * 1000);

  await Message.create(
    {
      id: msg.id,
      ticketId: ticket.id,
      contactId: contact.id,
      companyId,
      body,
      fromMe,
      // Histórico é conversa antiga: marcar como não lida acenderia o contador
      // de pendências de conversas que já foram respondidas há meses.
      read: true,
      mediaType: tipoFinal,
      mediaUrl,
      ack: fromMe ? mapStatusToAck(msg.history_context?.status) : 0,
      // Quem enviou digitou no app do celular — é a única autoria que se pode
      // afirmar aqui. Recebida não leva autor: quem escreveu foi o cliente.
      ...(fromMe ? camposDoAutor(AUTOR_CELULAR) : {}),
      createdAt: quando,
      updatedAt: quando
    } as any,
    { silent: true }
  );

  return true;
};

export default GravarMensagemDoHistorico;
