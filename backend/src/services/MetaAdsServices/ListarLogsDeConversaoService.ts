import MetaConversionLog from "../../models/MetaConversionLog";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";

const PAGE_SIZE = 30;

interface Request {
  companyId: number;
  /** "enviado" | "falhou"; qualquer outro valor = todos. */
  status?: string;
  pageNumber?: string | number;
}

/**
 * O registro de cada evento devolvido à Meta, do mais novo para o mais antigo.
 * O `status` é lista fechada: valor de fora é ignorado, nunca repassado ao SQL.
 */
const ListarLogsDeConversaoService = async ({
  companyId,
  status,
  pageNumber = 1
}: Request) => {
  const page = Math.max(1, Number(pageNumber) || 1);
  const offset = PAGE_SIZE * (page - 1);

  const where: any = { companyId };
  if (status === "enviado" || status === "falhou") where.status = status;

  const { count, rows } = await MetaConversionLog.findAndCountAll({
    where,
    include: [
      {
        model: Ticket,
        required: false,
        attributes: ["id", "uuid"],
        include: [{ model: Contact, attributes: ["id", "name", "number"] }]
      }
    ],
    order: [["createdAt", "DESC"], ["id", "DESC"]],
    limit: PAGE_SIZE,
    offset
  });

  return {
    logs: rows.map(l => ({
      id: l.id,
      createdAt: l.createdAt,
      eventName: l.eventName,
      origin: l.origin,
      status: l.status,
      error: l.error,
      value: l.value != null ? Number(l.value) : null,
      configName: l.configName,
      datasetId: l.datasetId,
      ticketId: l.ticketId,
      ticketUuid: (l as any).ticket?.uuid || null,
      contactName: (l as any).ticket?.contact?.name || null,
      contactNumber: (l as any).ticket?.contact?.number || null
    })),
    count,
    hasMore: offset + rows.length < count
  };
};

export default ListarLogsDeConversaoService;
