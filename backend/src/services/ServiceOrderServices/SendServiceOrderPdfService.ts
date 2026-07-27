import fs from "fs";
import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import ShowTicketService from "../TicketServices/ShowTicketService";
import SendWhatsAppMedia from "../WbotServices/SendWhatsAppMedia";
import GenerateServiceOrderPdfService from "./GenerateServiceOrderPdfService";
import ShowServiceOrderService from "./ShowServiceOrderService";
import { statusLabel } from "./serviceOrderStatus";

interface Request {
  id: string | number;
  companyId: number;
  ticketId?: number;
  body?: string;
}

const SendServiceOrderPdfService = async ({
  id,
  companyId,
  ticketId,
  body
}: Request): Promise<void> => {
  const serviceOrder = await ShowServiceOrderService(id, companyId);

  // Prioridade: ticket informado na chamada → ticket de origem da O.S. →
  // atendimento mais recente do mesmo contato.
  let targetTicketId = ticketId || serviceOrder.ticketId;

  if (!targetTicketId && serviceOrder.contactId) {
    const lastTicket = await Ticket.findOne({
      where: { contactId: serviceOrder.contactId, companyId },
      order: [["updatedAt", "DESC"]],
      attributes: ["id"]
    });
    targetTicketId = lastTicket?.id;
  }

  if (!targetTicketId) {
    throw new AppError("ERR_SERVICE_ORDER_NO_TICKET_TO_SEND");
  }

  const ticket = await ShowTicketService(targetTicketId, companyId);

  const { filePath, fileName } = await GenerateServiceOrderPdfService(
    id,
    companyId
  );

  const caption =
    body ||
    `Segue a Ordem de Serviço nº ${String(serviceOrder.number).padStart(
      4,
      "0"
    )} (${statusLabel(serviceOrder.status)}).`;

  // SendWhatsAppMedia é o dispatcher que já resolve o canal (oficial, uazapi,
  // hub, iasolution ou Baileys). Ele só usa path/mimetype/originalname do
  // objeto de mídia, então montamos um Multer.File mínimo.
  const media = {
    path: filePath,
    originalname: fileName,
    filename: fileName,
    mimetype: "application/pdf",
    size: fs.statSync(filePath).size
  } as Express.Multer.File;

  await SendWhatsAppMedia({ media, ticket, body: caption });
};

export default SendServiceOrderPdfService;
