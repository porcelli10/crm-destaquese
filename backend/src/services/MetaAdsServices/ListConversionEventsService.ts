import { Op } from "sequelize";
import TicketReferral from "../../models/TicketReferral";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";

const PAGE_SIZE = 20;

interface Request {
  companyId: number;
  /** "sent" (padrão), "pending" ou "all" */
  status?: string;
  pageNumber?: string | number;
}

/**
 * Conversões devolvidas à Meta, e as que ainda não foram.
 *
 * "Pendente" aqui quer dizer: veio de anúncio, tem id de clique, mas nada foi
 * enviado ainda — porque o negócio não fechou, não tem valor, ou a última
 * tentativa falhou. É a lista que responde "por que a campanha não está vendo
 * minhas vendas?" sem abrir log de container.
 */
const ListConversionEventsService = async ({
  companyId,
  status = "sent",
  pageNumber = 1
}: Request) => {
  const page = Math.max(1, Number(pageNumber) || 1);
  const offset = PAGE_SIZE * (page - 1);

  const where: any = { companyId };

  if (status === "sent") {
    where.conversionSentAt = { [Op.ne]: null };
  } else if (status === "pending") {
    where.conversionSentAt = null;
    // Sem id de clique não há o que enviar — não é pendência, é atendimento
    // que não veio de anúncio rastreável.
    where.ctwaClid = { [Op.ne]: null };
  }

  const { count, rows } = await TicketReferral.findAndCountAll({
    where,
    include: [
      {
        model: Ticket,
        attributes: ["id", "uuid", "status", "value"],
        include: [{ model: Contact, attributes: ["id", "name", "number"] }]
      }
    ],
    // Enviadas ordenam pela data do envio; as demais, pela chegada do lead —
    // em "pendentes" e "todas" o campo de envio é nulo na maioria das linhas,
    // e ordenar por ele deixaria a lista em ordem arbitrária.
    order:
      status === "sent"
        ? [["conversionSentAt", "DESC"]]
        : [["createdAt", "DESC"]],
    limit: PAGE_SIZE,
    offset
  });

  // Soma do que já foi devolvido à Meta — o número que o anunciante compara
  // com o relatório da campanha.
  const enviados = await TicketReferral.findAll({
    where: { companyId, conversionSentAt: { [Op.ne]: null } },
    attributes: ["conversionValue"]
  });

  const totalValue = enviados.reduce(
    (soma, r) => soma + (Number(r.conversionValue) || 0),
    0
  );

  return {
    events: rows.map(r => ({
      id: r.id,
      ticketId: r.ticketId,
      ticketUuid: (r as any).ticket?.uuid || null,
      contactName: (r as any).ticket?.contact?.name || null,
      contactNumber: (r as any).ticket?.contact?.number || null,
      sourceId: r.sourceId,
      sourceType: r.sourceType,
      headline: r.headline,
      hasClid: Boolean(r.ctwaClid),
      conversionSentAt: r.conversionSentAt,
      conversionValue: r.conversionValue,
      conversionEventId: r.conversionEventId,
      ticketValue: (r as any).ticket?.value ?? null,
      createdAt: r.createdAt
    })),
    count,
    hasMore: offset + rows.length < count,
    totals: { sentCount: enviados.length, sentValue: totalValue }
  };
};

export default ListConversionEventsService;
