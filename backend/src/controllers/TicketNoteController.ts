import * as Yup from "yup";
import { Request, Response } from "express";
import AppError from "../errors/AppError";
import TicketNote from "../models/TicketNote";
import Ticket from "../models/Ticket";
import User from "../models/User";

import ListTicketNotesService from "../services/TicketNoteService/ListTicketNotesService";
import CreateTicketNoteService from "../services/TicketNoteService/CreateTicketNoteService";
import UpdateTicketNoteService from "../services/TicketNoteService/UpdateTicketNoteService";
import ShowTicketNoteService from "../services/TicketNoteService/ShowTicketNoteService";
import FindAllTicketNotesService from "../services/TicketNoteService/FindAllTicketNotesService";
import DeleteTicketNoteService from "../services/TicketNoteService/DeleteTicketNoteService";
import AvisarNotaInternaService, {
  emitirNota
} from "../services/TicketNoteService/AvisarNotaInternaService";
import FindNotesByContactIdAndTicketId from "../services/TicketNoteService/FindNotesByContactIdAndTicketId";

type IndexQuery = {
  searchParam: string;
  pageNumber: string;
};

type StoreTicketNoteData = {
  note: string;
  userId: number;
  contactId: number | 0;
  ticketId: number | 0;
  id?: number | string;
};

type UpdateTicketNoteData = {
  note: string;
  id?: number | string;
  userId?: number | 0;
  contactId?: number | 0;
  ticketId?: number | 0;
};

type QueryFilteredNotes = {
  contactId: number | string;
  ticketId: number | string;
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { searchParam, pageNumber } = req.query as IndexQuery;
  const { companyId } = req.user;

  const { ticketNotes, count, hasMore } = await ListTicketNotesService({
    searchParam,
    pageNumber,
    companyId
  });

  return res.json({ ticketNotes, count, hasMore });
};

export const list = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;

  const ticketNotes: TicketNote[] = await FindAllTicketNotesService(companyId);

  return res.status(200).json(ticketNotes);
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const newTicketNote: StoreTicketNoteData = req.body;
  const { id: userId, companyId } = req.user;

  const schema = Yup.object().shape({
    note: Yup.string().required()
  });

  try {
    await schema.validate(newTicketNote);
  } catch (err) {
    throw new AppError(err.message);
  }

  /*
   * O ticket é procurado NA EMPRESA do token, e o contato vem dele — não do
   * corpo. Antes os dois ids vinham crus do chamador: um `ticketId` de outro
   * cliente do CRM penduraria uma nota num atendimento que não é desta
   * empresa. O card do Kanban manda só o ticket.
   */
  const ticket = await Ticket.findOne({
    where: { id: newTicketNote.ticketId, companyId },
    attributes: ["id", "contactId"]
  });
  if (!ticket) {
    throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }

  const ticketNote = await CreateTicketNoteService({
    note: newTicketNote.note,
    ticketId: ticket.id,
    contactId: ticket.contactId,
    userId
  });

  // Com o autor, como a listagem devolve: a tela acrescenta a nota à lista
  // sem recarregar, e sem o nome ela apareceria como anônima até o F5.
  const criada = await TicketNote.findByPk(ticketNote.id, {
    include: [{ model: User, as: "user", attributes: ["id", "name", "email"] }]
  });

  // Na conversa aberta e no popup do dono e dos participantes. Sem await: o
  // aviso não segura a resposta de quem acabou de salvar.
  AvisarNotaInternaService(
    criada || ticketNote,
    companyId,
    Number(userId),
    (criada as any)?.user?.name ?? null
  );

  return res.status(200).json(criada || ticketNote);
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const { id } = req.params;
  const { companyId } = req.user;

  const ticketNote = await ShowTicketNoteService(id, companyId);

  return res.status(200).json(ticketNote);
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const ticketNote: UpdateTicketNoteData = req.body;
  const { companyId } = req.user;

  const schema = Yup.object().shape({
    note: Yup.string()
  });

  try {
    await schema.validate(ticketNote);
  } catch (err) {
    throw new AppError(err.message);
  }

  const recordUpdated = await UpdateTicketNoteService({
    ...ticketNote,
    companyId
  });

  return res.status(200).json(recordUpdated);
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;
  const { companyId, id: userId, profile } = req.user;

  /*
   * Quem escreveu apaga a própria nota; admin apaga qualquer uma. Era só
   * admin, e no card do Kanban isso vira um atendente sem como corrigir a
   * anotação que acabou de errar. Nota de outra pessoa continua sendo de
   * admin — é registro de quem a fez.
   */
  const nota = await ShowTicketNoteService(id, companyId);
  if (profile !== "admin" && Number(nota.userId) !== Number(userId)) {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  await DeleteTicketNoteService(id, companyId);
  if (nota.ticketId) {
    emitirNota(companyId, Number(nota.ticketId), { action: "delete", id: Number(id) });
  }

  return res.status(200).json({ message: "Observação removida" });
};

export const findFilteredList = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;
  const { contactId, ticketId } = req.query as QueryFilteredNotes;
  if (!ticketId) {
    throw new AppError("ticketId é obrigatório", 400);
  }
  const notes: TicketNote[] = await FindNotesByContactIdAndTicketId({
    contactId,
    ticketId,
    companyId
  });

  return res.status(200).json(notes);
};
