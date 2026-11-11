import * as Yup from "yup";
import { Request, Response } from "express";
import { getIO } from "../libs/socket";
import { head } from "lodash";
import fs from "fs";
import path from "path";

import ListService from "../services/CampaignService/ListService";
import CreateService from "../services/CampaignService/CreateService";
import ShowService from "../services/CampaignService/ShowService";
import RelatorioDaCampanhaService from "../services/CampaignService/RelatorioDaCampanhaService";
import UpdateService from "../services/CampaignService/UpdateService";
import DeleteService from "../services/CampaignService/DeleteService";
import FindService from "../services/CampaignService/FindService";
import EstimarCustoDaCampanhaService, {
  TarifasDaPlataforma
} from "../services/CampaignService/EstimarCustoDaCampanhaService";
import { EMPRESA_DAS_TARIFAS } from "../helpers/custoDaCampanha";

import Campaign from "../models/Campaign";

import AppError from "../errors/AppError";
import { CancelService } from "../services/CampaignService/CancelService";
import { RestartService } from "../services/CampaignService/RestartService";
import TicketTag from "../models/TicketTag";
import Ticket from "../models/Ticket";
import Contact from "../models/Contact";
import ContactList from "../models/ContactList";
import ContactListItem from "../models/ContactListItem";

type IndexQuery = {
  searchParam: string;
  pageNumber: string;
  companyId: string | number;
};

import CanaisDisponiveisService from "../services/CampaignService/CanaisDisponiveisService";
import {
  contarPublico,
  lerFiltros,
  listarContatosDoPublico
} from "../services/CampaignService/PublicoDaCampanhaService";
import { serializarFiltros } from "../helpers/publicoDaCampanha";

type StoreData = {
  name: string;
  status: string;
  scheduledAt: string;
  companyId: number;
  contactListId: number;
  tagListId: number | string;
  fileListId: number;
  /** os canais da campanha; quem valida e grava e o GravarCanaisService */
  channels?: any[];
};

type FindParams = {
  companyId: string;
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { searchParam, pageNumber } = req.query as IndexQuery;
  const { companyId } = req.user;

  const { records, count, hasMore } = await ListService({
    searchParam,
    pageNumber,
    companyId
  });

  return res.json({ records, count, hasMore });
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const data = req.body as StoreData;

  const schema = Yup.object().shape({
    name: Yup.string().required()
  });

  try {
    await schema.validate(data);
  } catch (err: any) {
    throw new AppError(err.message);
  }

  if (typeof data.tagListId === 'number' && typeof data.contactListId !== 'number') {
    const tagId = data.tagListId;
    const campanhaNome = data.name;

    try {
      const contactListId = await createContactListFromTag(tagId, companyId, campanhaNome);

      const record = await CreateService({
        ...data,
        tagId: Number(data.tagListId),
        companyId,
        contactListId: contactListId,
      });
      const io = getIO();
      io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-campaign`, {
        action: "create",
        record
      });
      return res.status(200).json(record);
    } catch (error) {
      console.error('Error:', error);
      return res.status(500).json({ error: 'Error creating contact list' });
    }
  }

  if (typeof data.tagListId === 'number' && typeof data.contactListId === 'number') {
    const tagId = data.tagListId;
    const campanhaNome = data.name;

    try {
      const contactListId = await createContactListFromTagAndContactList(tagId, data.contactListId, companyId, campanhaNome);

      const record = await CreateService({
        ...data,
        tagId: Number(data.tagListId),
        companyId,
        contactListId: contactListId,
      });

      const io = getIO();

      io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-campaign`, {
        action: "create",
        record
      });

      return res.status(200).json(record);
    } catch (error) {
      console.error('Error:', error);
      return res.status(500).json({ error: 'Error creating contact list' });
    }
  }

  const record = await CreateService({
    ...data,
    tagId: null,
    companyId
  });

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-campaign`, {
    action: "create",
    record
  });

  return res.status(200).json(record);
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const { id } = req.params;
  const { companyId } = req.user;

  const record = await ShowService(id, companyId);

  return res.status(200).json(record);
};

/**
 * O relatório da campanha: a campanha leve e as contagens, sem a lista nem os
 * envios. Ver `RelatorioDaCampanhaService` para o porquê.
 */
export const report = async (req: Request, res: Response): Promise<Response> => {
  const { id } = req.params;
  const { companyId } = req.user;

  return res.status(200).json(await RelatorioDaCampanhaService(id, companyId));
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const data = req.body as StoreData;
  const { companyId } = req.user;

  const schema = Yup.object().shape({
    name: Yup.string().required()
  });

  try {
    await schema.validate(data);
  } catch (err: any) {
    throw new AppError(err.message);
  }

  const { id } = req.params;

  const record = await UpdateService({
    ...data,
    tagId: typeof data.tagListId === 'number' ? Number(data.tagListId) : null,
    id
  }, companyId);

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-campaign`, {
    action: "update",
    record
  });

  return res.status(200).json(record);
};

export const cancel = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;
  const { companyId } = req.user;

  await CancelService(+id, companyId);

  return res.status(204).json({ message: "Cancelamento realizado" });
};

export const restart = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;
  const { companyId } = req.user;

  await RestartService(+id, companyId);

  return res.status(204).json({ message: "Reinício dos disparos" });
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;
  const { companyId } = req.user;

  await DeleteService(id, companyId);

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-campaign`, {
    action: "delete",
    id
  });

  return res.status(200).json({ message: "Campaign deleted" });
};

export const findList = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const params = req.query as FindParams;
  const records: Campaign[] = await FindService(params);

  return res.status(200).json(records);
};

export const mediaUpload = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;
  const { companyId } = req.user;
  const files = req.files as Express.Multer.File[];
  const file = head(files);

  try {
    const campaign = await Campaign.findOne({ where: { id, companyId } });
    if (!campaign) {
      throw new AppError("ERR_NO_CAMPAIGN_FOUND", 404);
    }
    campaign.mediaPath = file.filename;
    campaign.mediaName = file.originalname;
    await campaign.save();
    return res.send({ mensagem: "Mensagem enviada" });
  } catch (err: any) {
    throw new AppError(err.message);
  }
};

export const deleteMedia = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;
  const { companyId } = req.user;

  try {
    const campaign = await Campaign.findOne({ where: { id, companyId } });
    if (!campaign) {
      throw new AppError("ERR_NO_CAMPAIGN_FOUND", 404);
    }
    const filePath = path.resolve("public", campaign.mediaPath);
    const fileExists = fs.existsSync(filePath);
    if (fileExists) {
      fs.unlinkSync(filePath);
    }

    campaign.mediaPath = null;
    campaign.mediaName = null;
    await campaign.save();
    return res.send({ mensagem: "Arquivo excluído" });
  } catch (err: any) {
    throw new AppError(err.message);
  }
};

export async function createContactListFromTag(tagId: number, companyId: number, campanhaNome: string) : Promise<number> {
  const currentDate = new Date();
  const formattedDate = currentDate.toISOString();

  try {
    const ticketTags = await TicketTag.findAll({ where: { tagId } });
    const ticketIds = ticketTags.map((ticketTag) => ticketTag.ticketId);

    const tickets = await Ticket.findAll({ where: { id: ticketIds } });
    const contactIds = tickets.map((ticket) => ticket.contactId);

    const selectedContacts = await Contact.findAll({ where: { id: contactIds } });

    const randomName = `${campanhaNome} | TAG: ${tagId} - ${formattedDate}`
    const contactList = await ContactList.create({ name: randomName, companyId: companyId });

    const { id: contactListId } = contactList;

    const setContacts = new Set(selectedContacts);
    const contacts = Array.from(setContacts);

    const contactListItems = contacts.map((contact) => ({
      name: contact.name,
      number: contact.number,
      email: contact.email,
      contactListId,
      companyId,
      isWhatsappValid: true,
    }));

    await ContactListItem.bulkCreate(contactListItems);

    return contactListId;
  } catch (error) {
    console.error('Error creating contact list:', error);
    throw error;
  }
}

export async function createContactListFromTagAndContactList(tagId: number, contactListId: number, companyId: number, campanhaNome: string) : Promise<number> {
  const currentDate = new Date();
  const formattedDate = currentDate.toISOString();

  try {
    const ticketTags = await TicketTag.findAll({ where: { tagId } });
    const ticketIds = ticketTags.map((ticketTag) => ticketTag.ticketId);

    const tickets = await Ticket.findAll({ where: { id: ticketIds } });
    const contactIds = tickets.map((ticket) => ticket.contactId);

    const selectedContactListItems = await ContactListItem.findAll({ where: { contactListId } })
    const ticketContacts = await Contact.findAll({ where: { id: contactIds } });

    const contactMap = new Map<string, {email: string, name: string, number: string}>();

    selectedContactListItems.forEach(contact => {
      contactMap.set(contact.number, {email: contact.email, name: contact.name, number: contact.number});
    });

    ticketContacts.forEach(contact => {
      contactMap.set(contact.number, {email: contact.email, name: contact.name, number: contact.number});
    });

    const mergedContacts = Array.from(contactMap.values());

    const randomName = `${campanhaNome} | TAG: ${tagId} - ${formattedDate}`
    const contactList = await ContactList.create({ name: randomName, companyId: companyId });

    const { id } = contactList;

    const contactLists = mergedContacts.map((contact) => ({
      name: contact.name,
      number: contact.number,
      email: contact.email,
      contactListId: id,
      companyId,
      isWhatsappValid: true,

    }));

    await ContactListItem.bulkCreate(contactLists);

    return id;
  } catch (error) {
    console.error('Error creating contact list:', error);
    throw error;
  }
}

/**
 * GET /campaigns/channels
 *
 * Quais canais esta empresa consegue usar. Nao e admin de proposito: quem
 * monta campanha nao e necessariamente quem conecta as contas, e sem isto o
 * atendente veria os tres canais cinzas sem saber por que.
 */
export const channels = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;

  return res.json({ canais: await CanaisDisponiveisService(companyId) });
};

/**
 * Quantos contatos aquele filtro alcança HOJE.
 *
 * Existe porque disparo em massa não tem desfazer: a pessoa precisa ver o
 * tamanho do público — e quantos dele estão salvos só com o número — ANTES
 * de apertar o botão. Sem isso, o primeiro sinal de que o filtro estava
 * errado é o cliente reclamando.
 *
 * A empresa vem do TOKEN, nunca do corpo: aceitar um `companyId` daí
 * transformaria esta rota numa forma de contar a base de outro cliente do
 * CRM, filtro a filtro.
 */
export const audiencePreview = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;

  /*
   * O filtro passa pela MESMA peneira da gravação antes de contar.
   *
   * Sem isso, a prévia poderia responder por um filtro que o `salvar`
   * descartaria — e a tela prometeria um número que a campanha não
   * cumpre. É o mesmo motivo de o `buildWhere` dos Relatórios ser único.
   */
  const filtros = lerFiltros(serializarFiltros(req.body?.filtros));

  const resumo = await contarPublico(companyId, filtros);

  return res.json(resumo);
};

/**
 * Os contatos de um público, em páginas — a lista em que a tela marca e
 * desmarca quem recebe a campanha.
 *
 * O filtro passa pela MESMA peneira da gravação (`serializarFiltros`) e a
 * empresa sai do token: ver `audiencePreview`.
 */
export const audienceContacts = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;

  const filtros = lerFiltros(serializarFiltros(req.body?.filtros));

  const resposta = await listarContatosDoPublico(companyId, filtros, {
    busca: req.body?.busca,
    pagina: req.body?.pagina
  });

  return res.json(resposta);
};

/**
 * O custo estimado na Meta de um disparo, para o popup de confirmação ANTES de
 * agendar a campanha.
 *
 * Recebe a contagem que a tela já mostra no bloco de público — assim o número
 * do popup bate com o que está logo acima — e o template escolhido; o preço
 * (categoria + tarifa configurada + tarifa cobrada) é resolvido no serviço.
 *
 * A empresa vem do TOKEN, nunca do corpo: o `whatsappId` é conferido contra ela
 * no serviço, como em `audiencePreview`.
 */
export const costEstimate = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;
  const { whatsappId, templateName } = req.body;
  const contatos = Math.max(0, Math.floor(Number(req.body?.contatos) || 0));

  if (!whatsappId || !templateName) {
    throw new AppError("whatsappId e templateName são obrigatórios", 400);
  }

  const resultado = await EstimarCustoDaCampanhaService({
    companyId,
    whatsappId: Number(whatsappId),
    templateName: String(templateName),
    contatos
  });

  return res.json(resultado);
};

/**
 * As tarifas de campanha da plataforma (Empresa 1), iguais para todas as
 * empresas. `editavel` diz à tela se quem pergunta pode mudá-las.
 */
export const costRates = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const tarifas = await TarifasDaPlataforma();
  return res.json({
    ...tarifas,
    editavel:
      Number(req.user.companyId) === EMPRESA_DAS_TARIFAS &&
      req.user.profile === "admin"
  });
};
