import * as Yup from "yup";
import { Request, Response } from "express";
import { getIO } from "../libs/socket";

import ListContactsService from "../services/ContactServices/ListContactsService";
import CreateContactService from "../services/ContactServices/CreateContactService";
import ShowContactService from "../services/ContactServices/ShowContactService";
import UpdateContactService from "../services/ContactServices/UpdateContactService";
import DeleteContactService from "../services/ContactServices/DeleteContactService";
import GetContactService from "../services/ContactServices/GetContactService";

import CheckContactNumber from "../services/WbotServices/CheckNumber";
import CheckIsValidContact from "../services/WbotServices/CheckIsValidContact";
import GetProfilePicUrl from "../services/WbotServices/GetProfilePicUrl";
import AppError from "../errors/AppError";
import SimpleListService, {
  SearchContactParams
} from "../services/ContactServices/SimpleListService";
import ContactCustomField from "../models/ContactCustomField";
import { logger } from "../utils/logger";
import ToggleDisableBotContactService from "../services/ContactServices/ToggleDisableBotContactService";
import SetContactNameFromAgentService from "../services/ContactServices/SetContactNameFromAgentService";
import SetContactEmailFromAgentService from "../services/ContactServices/SetContactEmailFromAgentService";
import AniversariantesDoDiaService from "../services/ContactServices/AniversariantesDoDiaService";

type IndexQuery = {
  searchParam: string;
  pageNumber: string;
};

type IndexGetContactQuery = {
  name: string;
  number: string;
};

interface ExtraInfo extends ContactCustomField {
  name: string;
  value: string;
}
interface ContactData {
  name: string;
  number: string;
  email?: string;
  extraInfo?: ExtraInfo[];
  /** `AAAA-MM-DD`. Alimenta a mensagem de aniversário. */
  birthDate?: string | null;
}

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { searchParam, pageNumber } = req.query as IndexQuery;
  const { companyId } = req.user;

  const { contacts, count, hasMore } = await ListContactsService({
    searchParam,
    pageNumber,
    companyId
  });

  return res.json({ contacts, count, hasMore });
};

export const getContact = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { name, number } = req.body as IndexGetContactQuery;
  const { companyId } = req.user;

  const contact = await GetContactService({
    name,
    number,
    companyId
  });

  return res.status(200).json(contact);
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const newContact: ContactData = req.body;
  newContact.number = newContact.number.replace(/\D/g, '');

  const schema = Yup.object().shape({
    name: Yup.string().required(),
    number: Yup.string()
      .required()
      .matches(/^\d+$/, "Invalid number format. Only numbers is allowed.")
  });

  const contact = await createNewContact(newContact,companyId,schema);

  return res.status(200).json(contact);
};

export const storeUpload = async (req: Request, res: Response) : Promise<Response> => {

  const {companyId} = req.user;
  const contacts = req.body;

  let errorBag = [];
  let contactAdded = [];

  const schema = Yup.object().shape({
    name: Yup.string().required(),
    number: Yup.string().required()
  });

  const promises = contacts.map(async contact => {

    try{

      // Célula ausente, vazia ou numérica (o xlsx entrega telefone como number)
      // não pode derrubar a importação inteira: coagimos para string e, se o
      // número ficar vazio, o schema abaixo reprova só esta linha (errorBag).
      const newContact : ContactData = {
        name: String(contact?.Nome ?? "").trim(),
        number: String(contact?.Telefone ?? "").replace(/\D/g, '')
      }

      const contact2 = await createUploadedContact( newContact, companyId, schema )
      contactAdded.push( {contactName: contact2.name, contactId: contact2.id} );

    }catch(e){
      // A tela lê `error.message`; o objeto de erro cru perde o `message` no
      // JSON (não é enumerável), então mandamos a string já extraída.
      errorBag.push({contactName: contact?.Nome, error: { message: e?.message || String(e) }});
    }
  });

  await Promise.all(promises);

  return res.status(200).json({newContacts: contactAdded, errorBag: errorBag});
}

export const show = async (req: Request, res: Response): Promise<Response> => {
  const { contactId } = req.params;
  const { companyId } = req.user;

  const contact = await ShowContactService(contactId, companyId);

  return res.status(200).json(contact);
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const contactData: ContactData = req.body;
  const { companyId } = req.user;

  contactData.number = contactData.number.replace(/\D/g, '');

  const schema = Yup.object().shape({
    name: Yup.string(),
    number: Yup.string().matches(
      /^\d+$/,
      "Invalid number format. Only numbers is allowed."
    )
  });

  try {
    await schema.validate(contactData);
  } catch (err: any) {
    throw new AppError(err.message);
  }

  contactData.number = contactData.number.replace(/\D/g, "");

  await CheckIsValidContact(contactData.number, companyId);
  const validNumber = await CheckContactNumber(contactData.number, companyId);
  const number = validNumber.jid.replace(/\D/g, "");
  contactData.number = number;

  const { contactId } = req.params;

  const contact = await UpdateContactService({
    contactData,
    contactId,
    companyId
  });

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-contact`, {
    action: "update",
    contact
  });

  return res.status(200).json(contact);
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { contactId } = req.params;
  const { companyId } = req.user;

  await ShowContactService(contactId, companyId);

  await DeleteContactService(contactId);

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-contact`, {
    action: "delete",
    contactId
  });

  return res.status(200).json({ message: "Contact deleted" });
};

export const list = async (req: Request, res: Response): Promise<Response> => {
  const { name } = req.query as unknown as SearchContactParams;
  const { companyId } = req.user;

  const contacts = await SimpleListService({ name, companyId });

  return res.json(contacts);
};

const createNewContact = async ( newContact : ContactData, companyId : number, schema : any ) => {

    try{
      await schema.validate(newContact);
    }catch(err:any){
      throw new AppError(err.message);
    }

    logger.info(newContact);

    await CheckIsValidContact(newContact.number, companyId);
    const number = newContact.number.replace(/\D/g, "");
    const validNumber = await CheckContactNumber(number, companyId);

    if( !validNumber )
      throw new AppError("Não foi possível localizar o número informado no Whatsapp");

    newContact.number = number;

    /**
     * Código desabilitado por demora no retorno
     */
    // const profilePicUrl = await GetProfilePicUrl(validNumber.jid, companyId);

    const contact = await CreateContactService({
      ...newContact,
      // profilePicUrl,
      companyId
    });

    const io = getIO();
    io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-contact`, {
      action: "create",
      contact
    });

    return contact;
}

const createUploadedContact = async ( newContact : ContactData, companyId : number, schema : any) => {

  try{
    await schema.validate(newContact);
  }catch(err:any){
    throw new AppError(err.message);
  }

  newContact.number = newContact.number.replace(/\D/g, "");
  const contact = await CreateContactService({
    ...newContact,
    companyId
  });

  const io = getIO();
    io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-contact`, {
      action: "create",
      contact
    });

  return contact;
}

export const toggleDisableBot = async (req: Request, res: Response): Promise<Response> => {
  var { contactId } = req.params;
  const { companyId } = req.user;
  const contact = await ToggleDisableBotContactService({ contactId });

  const io = getIO();
  io.of(String(companyId))
    .emit(`company-${companyId}-contact`, {
      action: "update",
      contact
    });

  return res.status(200).json(contact);
};

/**
 * API externa (token da CONEXÃO): o agente de IA espelha o nome que o cliente
 * disse na conversa. Só grava quando o contato ainda não tem nome de gente —
 * ver a trava no serviço.
 *
 * POST /api/contacts/nome
 * headers: Authorization: Bearer <TOKEN DA CONEXÃO>
 * body: { number: "5519999999999", name: "Marcos" }
 */
export const setNomeViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { number, name } = req.body as { number?: string; name?: string };

  if (!number || !name) {
    throw new AppError("Informe 'number' e 'name'", 400);
  }

  const resultado = await SetContactNameFromAgentService({
    whatsappId,
    number,
    name
  });

  return res.status(200).json(resultado);
};

/**
 * API externa (token da CONEXÃO): o agente de IA espelha o e-mail que o cliente
 * deu na conversa (ao agendar). É o e-mail que vai, em hash, junto com o
 * telefone nas conversões e nos públicos da Meta.
 *
 * POST /api/contacts/email
 * headers: Authorization: Bearer <TOKEN DA CONEXÃO>
 * body: { number: "5519999999999", email: "cliente@exemplo.com" }
 */
export const setEmailViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { number, email } = req.body as { number?: string; email?: string };

  if (!number || !email) {
    throw new AppError("Informe 'number' e 'email'", 400);
  }

  const resultado = await SetContactEmailFromAgentService({
    whatsappId,
    number,
    email
  });

  return res.status(200).json(resultado);
};

/** Aniversariantes de hoje, para o aviso no painel. A empresa vem do token. */
export const birthdaysToday = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;
  const resultado = await AniversariantesDoDiaService(Number(companyId));
  return res.json(resultado);
};
