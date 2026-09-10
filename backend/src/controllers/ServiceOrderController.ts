import * as Yup from "yup";
import { Request, Response } from "express";
import fs from "fs";
import AppError from "../errors/AppError";

import CreateServiceOrderService from "../services/ServiceOrderServices/CreateServiceOrderService";
import ListServiceOrdersService from "../services/ServiceOrderServices/ListServiceOrdersService";
import ListServiceOrderBoardService from "../services/ServiceOrderServices/ListServiceOrderBoardService";
import ShowServiceOrderService from "../services/ServiceOrderServices/ShowServiceOrderService";
import UpdateServiceOrderService from "../services/ServiceOrderServices/UpdateServiceOrderService";
import DeleteServiceOrderService from "../services/ServiceOrderServices/DeleteServiceOrderService";
import GenerateServiceOrderPdfService from "../services/ServiceOrderServices/GenerateServiceOrderPdfService";
import SendServiceOrderPdfService from "../services/ServiceOrderServices/SendServiceOrderPdfService";
import {
  ShowServiceOrderTemplateService,
  UpdateServiceOrderTemplateService
} from "../services/ServiceOrderServices/ServiceOrderTemplateSettings";
import { NOMES_DAS_VARIAVEIS } from "../services/ServiceOrderServices/valoresDaOs";
import { SERVICE_ORDER_STATUSES } from "../services/ServiceOrderServices/serviceOrderStatus";
import {
  ShowServiceOrderNotificationsService,
  UpdateServiceOrderNotificationsService
} from "../services/ServiceOrderServices/ServiceOrderNotificationSettings";
import { NOTIFICATION_VARIABLES } from "../services/ServiceOrderServices/serviceOrderNotifications";
import {
  ShowServiceOrderLogoService,
  SaveServiceOrderLogoService,
  RemoveServiceOrderLogoService
} from "../services/ServiceOrderServices/ServiceOrderLogoService";

type IndexQuery = {
  searchParam?: string;
  status?: string;
  contactId?: string;
  ticketId?: string;
  dateFrom?: string;
  dateTo?: string;
  pageNumber?: string;
};

const itemSchema = Yup.object().shape({
  description: Yup.string().required(),
  type: Yup.string(),
  quantity: Yup.number(),
  unitPrice: Yup.number()
});

// GET /service-orders/board — as O.S. agrupadas por status (quadro Kanban).
//
// Mover um cartao NAO passa por aqui: usa o "PUT /service-orders/:id" de
// sempre, com { status }. E o UpdateServiceOrderService que carimba o
// historico, marca approvedAt/closedAt e dispara o aviso ao cliente — uma
// segunda implementacao da troca de status faria o quadro e a tela de edicao
// se comportarem diferente, e a diferenca seria silenciosa.
export const board = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const { searchParam, contactId, dateFrom, dateTo } = req.query as IndexQuery;

  const resultado = await ListServiceOrderBoardService({
    companyId,
    searchParam,
    contactId,
    dateFrom,
    dateTo
  });

  return res.json(resultado);
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const {
    searchParam,
    status,
    contactId,
    ticketId,
    dateFrom,
    dateTo,
    pageNumber
  } = req.query as IndexQuery;

  const { serviceOrders, count, hasMore } = await ListServiceOrdersService({
    companyId,
    searchParam,
    status,
    contactId,
    ticketId,
    dateFrom,
    dateTo,
    pageNumber
  });

  return res.json({ serviceOrders, count, hasMore });
};

export const statuses = async (
  _req: Request,
  res: Response
): Promise<Response> => {
  return res.json(SERVICE_ORDER_STATUSES);
};

export const notifications = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;

  const config = await ShowServiceOrderNotificationsService(companyId);

  return res.json({ notifications: config, variables: NOTIFICATION_VARIABLES });
};

export const updateNotifications = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  // Configuração vale para a empresa toda — mesma régua do resto de Settings.
  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const config = await UpdateServiceOrderNotificationsService(
    companyId,
    req.body?.notifications
  );

  return res.json({ notifications: config, variables: NOTIFICATION_VARIABLES });
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id: userId } = req.user;

  const schema = Yup.object().shape({
    customerName: Yup.string(),
    ticketId: Yup.number().nullable(),
    // `nullable` porque o modal manda `contactId: null` quando ninguém escolheu
    // contato — que é o caso da O.S. do balcão. Sem isso o Yup recusaria a
    // criação com "must be a `number` type", e o sintoma seria "não consigo mais
    // salvar O.S.".
    contactId: Yup.number().nullable(),
    reportedIssue: Yup.string(),
    items: Yup.array().of(itemSchema)
  });

  try {
    await schema.validate(req.body);
  } catch (err) {
    throw new AppError(err.message);
  }

  const serviceOrder = await CreateServiceOrderService({
    ...req.body,
    companyId,
    userId: +userId
  });

  return res.status(200).json(serviceOrder);
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const { id } = req.params;
  const { companyId } = req.user;

  const serviceOrder = await ShowServiceOrderService(id, companyId);

  return res.status(200).json(serviceOrder);
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;
  const { companyId, id: userId } = req.user;

  const schema = Yup.object().shape({
    status: Yup.string(),
    items: Yup.array().of(itemSchema)
  });

  try {
    await schema.validate(req.body);
  } catch (err) {
    throw new AppError(err.message);
  }

  const serviceOrder = await UpdateServiceOrderService({
    ...req.body,
    id,
    companyId,
    userId: +userId
  });

  return res.status(200).json(serviceOrder);
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;
  const { companyId, profile } = req.user;

  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  await DeleteServiceOrderService(id, companyId);

  return res.status(200).json({ message: "Ordem de serviço removida" });
};

export const pdf = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const { companyId } = req.user;

  const { filePath, fileName } = await GenerateServiceOrderPdfService(
    id,
    companyId
  );

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${fileName}"`);

  const stream = fs.createReadStream(filePath);
  stream.pipe(res);
};

/**
 * Manda a O.S. ao cliente.
 *
 * **Responde 200 mesmo quando não deu**, com `{ ok: false, motivo, mensagem,
 * link }`, e isso é deliberado: os casos que não são erro de programa — a
 * janela de 24h fechada, o telefone pela metade — pedem uma AÇÃO de quem
 * clicou, e a ação costuma ser copiar o link público da O.S. Um `AppError`
 * viraria um toast de dois segundos com uma URL longa dentro, impossível de
 * copiar, e foi assim que o `ERR_SERVICE_ORDER_NO_TICKET_TO_SEND` cru chegou à
 * tela por dois meses.
 *
 * Falha de verdade (a Meta recusando o envio) continua lançando lá de dentro,
 * já com a frase traduzida pelo `motivoDaFalhaNoEnvio`.
 */
export const send = async (req: Request, res: Response): Promise<Response> => {
  const { id } = req.params;
  const { companyId } = req.user;
  const { ticketId, body } = req.body;

  const resultado = await SendServiceOrderPdfService({
    id,
    companyId,
    ticketId,
    body
  });

  return res.status(200).json({
    ...resultado,
    message: resultado.ok ? "Ordem de serviço enviada" : resultado.mensagem
  });
};

export const template = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;

  const config = await ShowServiceOrderTemplateService(companyId);

  return res.json({ template: config, variables: NOMES_DAS_VARIAVEIS });
};

export const updateTemplate = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  // Configuração vale para a empresa toda — mesma régua dos Avisos.
  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const config = await UpdateServiceOrderTemplateService(
    companyId,
    req.body?.template
  );

  return res.json({ template: config, variables: NOMES_DAS_VARIAVEIS });
};

export const logo = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;

  const result = await ShowServiceOrderLogoService(companyId);

  return res.status(200).json(result);
};

export const uploadLogo = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  // A logo vale para a empresa toda — mesma régua dos Avisos.
  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const result = await SaveServiceOrderLogoService(
    companyId,
    req.file as Express.Multer.File
  );

  return res.status(200).json(result);
};

export const removeLogo = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  await RemoveServiceOrderLogoService(companyId);

  return res.status(200).json({ fileName: null });
};
