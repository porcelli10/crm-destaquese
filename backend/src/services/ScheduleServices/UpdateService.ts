import * as Yup from "yup";

import AppError from "../../errors/AppError";
import Schedule from "../../models/Schedule";
import ShowService from "./ShowService";
import { templateDoCorpo } from "../../helpers/templateDoAgendamento";

interface ScheduleData {
  id?: number;
  body?: string;
  sendAt?: string;
  sentAt?: string;
  contactId?: number;
  companyId?: number;
  ticketId?: number;
  userId?: number;
  templateName?: string;
  templateLanguage?: string;
  templateVariables?: unknown;
}

interface Request {
  scheduleData: ScheduleData;
  id: string | number;
  companyId: number;
}

const UpdateUserService = async ({
  scheduleData,
  id,
  companyId
}: Request): Promise<Schedule | undefined> => {
  const schedule = await ShowService(id, companyId);

  if (schedule?.companyId !== companyId) {
    throw new AppError("Não é possível alterar registros de outra empresa");
  }

  // `templateName` ausente no corpo não mexe no template gravado; presente
  // (mesmo vazio) decide: vazio volta o agendamento para texto.
  const mexeNoTemplate = "templateName" in scheduleData;
  const template = mexeNoTemplate ? templateDoCorpo(scheduleData) : null;
  const usaTemplate = template ? !!template.templateName : !!schedule.templateName;

  const schema = Yup.object().shape({
    body: usaTemplate ? Yup.string() : Yup.string().min(5)
  });

  const {
    body,
    sendAt,
    sentAt,
    contactId,
    ticketId,
    userId,
  } = scheduleData;

  try {
    await schema.validate({ body });
  } catch (err: any) {
    throw new AppError(err.message);
  }

  await schedule.update({
    body,
    sendAt,
    sentAt,
    contactId,
    ticketId,
    userId,
    ...(template || {})
  });

  await schedule.reload();
  return schedule;
};

export default UpdateUserService;
