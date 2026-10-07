import Message from "../../models/Message";
import LocalizarCardViaApiService from "./LocalizarCardViaApiService";

interface Request {
  whatsappId: number;
  number?: string;
  ticketId?: number;
  /** quantas mensagens, contadas do FIM da conversa (padrão 50, teto 200) */
  limit?: number;
}

export interface MensagemDaApi {
  id: string;
  fromMe: boolean;
  body: string;
  mediaType: string | null;
  /**
   * Status de entrega do WhatsApp: 0 pendente/falhou, 1 chegou ao servidor,
   * 2 entregue no aparelho, 3 lida.
   */
  ack: number;
  read: boolean;
  /** por que não foi entregue, quando `ack === 0` e o CRM soube o motivo */
  failureReason: string | null;
  createdAt: Date;
}

export interface MensagensDoCard {
  ticketId: number;
  number: string;
  total: number;
  messages: MensagemDaApi[];
}

const LIMITE_PADRAO = 50;
const LIMITE_MAXIMO = 200;

/**
 * As mensagens de um card, com o `ack`, pela API externa (token da conexão).
 *
 * ## Por quê
 *
 * Era o recurso mais útil da API do CRM antigo (DKW): `GET /ticket/:id/messages`
 * com `ack` por mensagem. Com ele dava para cravar, numa auditoria de "a IA
 * não respondeu", se a mensagem saiu e não foi entregue (ack 0, culpa do
 * canal) ou se nunca chegou ao CRM (culpa do agente). O dado sempre existiu
 * aqui em `Messages.ack` + `failureReason`; só não saía pela API.
 *
 * Devolve as ÚLTIMAS `limit` mensagens, em ordem cronológica, sem o corpo
 * bruto do provedor (`dataJson`) — é leitura de diagnóstico, não espelho.
 */
const ListarMensagensViaApiService = async ({
  whatsappId,
  number,
  ticketId,
  limit
}: Request): Promise<MensagensDoCard> => {
  const { companyId, ticket, contact } = await LocalizarCardViaApiService({
    whatsappId,
    number,
    ticketId
  });

  const pedido = Number(limit);
  const quantas =
    Number.isFinite(pedido) && pedido > 0
      ? Math.min(Math.floor(pedido), LIMITE_MAXIMO)
      : LIMITE_PADRAO;

  const { count, rows } = await Message.findAndCountAll({
    where: { ticketId: ticket.id, companyId },
    attributes: [
      "id",
      "fromMe",
      "body",
      "mediaType",
      "ack",
      "read",
      "failureReason",
      "createdAt"
    ],
    order: [["createdAt", "DESC"]],
    limit: quantas
  });

  const messages = rows.reverse().map(m => ({
    id: m.id,
    fromMe: Boolean(m.fromMe),
    body: m.body || "",
    mediaType: m.mediaType || null,
    ack: Number(m.ack) || 0,
    read: Boolean(m.read),
    failureReason: m.failureReason || null,
    createdAt: m.createdAt
  }));

  return { ticketId: ticket.id, number: contact.number, total: count, messages };
};

export default ListarMensagensViaApiService;
