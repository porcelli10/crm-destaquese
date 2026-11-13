import * as Yup from "yup";

import AppError from "../../errors/AppError";
import Schedule from "../../models/Schedule";
import { templateDoCorpo } from "../../helpers/templateDoAgendamento";

interface Request {
  body: string;
  sendAt: string;
  contactId: number | string;
  companyId: number | string;
  ticketId?: number | string;
  userId?: number | string;
  templateName?: string;
  templateLanguage?: string;
  templateVariables?: unknown;
}

const CreateService = async ({
  body,
  sendAt,
  contactId,
  companyId,
  ticketId,
  userId,
  templateName,
  templateLanguage,
  templateVariables
}: Request): Promise<Schedule> => {
  // Com template o texto é só a prévia (o que sai é o modelo aprovado), então
  // não se exige o mínimo de 5 caracteres.
  const template = templateDoCorpo({ templateName, templateLanguage, templateVariables });

  const schema = Yup.object().shape({
    body: template.templateName ? Yup.string() : Yup.string().required().min(5),
    sendAt: Yup.string().required()
  });

  try {
    await schema.validate({ body, sendAt });
  } catch (err: any) {
    throw new AppError(err.message);
  }

  const schedule = await Schedule.create(
    {
      body,
      sendAt,
      contactId,
      companyId,
      ticketId,
      userId,
      ...template,
      status: 'PENDENTE'
    }
  );

  await schedule.reload();

  return schedule;
};

export default CreateService;
