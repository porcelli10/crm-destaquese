import { Request, Response } from "express";

import AppError from "../errors/AppError";
import TicketsReportService from "../services/ReportService/TicketsReportService";

export const tickets = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  // Relatório mostra o atendimento da empresa inteira — mesma régua do
  // Dashboard, que já é admin ("dashboard:view" nas regras do frontend).
  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const {
    dateFrom,
    dateTo,
    tagIds,
    tagMode,
    queueIds,
    userIds,
    whatsappIds,
    status,
    pageNumber
  } = req.query as any;

  const report = await TicketsReportService({
    companyId,
    dateFrom,
    dateTo,
    tagIds,
    tagMode,
    queueIds,
    userIds,
    whatsappIds,
    status,
    pageNumber
  });

  return res.json(report);
};
