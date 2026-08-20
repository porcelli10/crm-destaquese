import { Request, Response } from "express";

import AppError from "../errors/AppError";
import TicketsReportService from "../services/ReportService/TicketsReportService";
import MarginReportService from "../services/ReportService/MarginReportService";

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
    closeReasonIds,
    platforms,
    answeredVia,
    scheduled,
    supportWait,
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
    closeReasonIds,
    platforms,
    answeredVia,
    scheduled,
    supportWait,
    status,
    pageNumber
  });

  return res.json(report);
};

/*
 * GET /reports/margin — margem por O.S. concluida.
 *
 * Admin, como o resto dos relatorios: custo de peca nao e numero para a equipe
 * toda ver.
 */
export const margin = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const { dateFrom, dateTo, technicianId } = req.query as any;

  return res.json(
    await MarginReportService({ companyId, dateFrom, dateTo, technicianId })
  );
};
