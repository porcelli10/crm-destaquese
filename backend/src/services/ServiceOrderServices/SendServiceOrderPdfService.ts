import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import fs from "fs";
import AppError from "../../errors/AppError";
import ShowTicketService from "../TicketServices/ShowTicketService";
import SendWhatsAppMedia from "../WbotServices/SendWhatsAppMedia";
import GenerateServiceOrderPdfService from "./GenerateServiceOrderPdfService";
import ShowServiceOrderService from "./ShowServiceOrderService";
import { statusLabel } from "./serviceOrderStatus";
import {
  formatServiceOrderNumber,
  resolveServiceOrderTicketId
} from "./helpers";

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

  const targetTicketId = await resolveServiceOrderTicketId(
    serviceOrder,
    companyId,
    ticketId
  );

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
    `Segue a Ordem de Serviço nº ${formatServiceOrderNumber(
      serviceOrder.number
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

  await SendWhatsAppMedia({ media, ticket, body: caption, autor: AUTOR_SISTEMA });
};

export default SendServiceOrderPdfService;
