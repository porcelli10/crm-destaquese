import { Request, Response } from "express";
import { getIO } from "../libs/socket";

import ShowTicketService from "../services/TicketServices/ShowTicketService";
import AppError from "../errors/AppError";
import Tag from "../models/Tag";

import CreateService from "../services/TagServices/CreateService";
import ListService from "../services/TagServices/ListService";
import UpdateService from "../services/TagServices/UpdateService";
import ShowService from "../services/TagServices/ShowService";
import DeleteService from "../services/TagServices/DeleteService";
import SimpleListService from "../services/TagServices/SimpleListService";
import SyncTagService from "../services/TagServices/SyncTagsService";
import KanbanListService from "../services/TagServices/KanbanListService";
import AddTagToContactService from "../services/TagServices/AddTagToContactService";
import RemoveTagFromContactService from "../services/TagServices/RemoveTagFromContactService";
import { salaDeFila } from "../libs/salasDeSocket";

type IndexQuery = {
  searchParam?: string;
  pageNumber?: string | number;
  kanban?: number;
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { pageNumber, searchParam } = req.query as IndexQuery;
  const { companyId } = req.user;

  const { tags, count, hasMore } = await ListService({
    searchParam,
    pageNumber,
    companyId
  });

  return res.json({ tags, count, hasMore });
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const { name, color, kanban, pipelineId, manterAgentePausado } = req.body;
  const { companyId } = req.user;

  // Etiqueta comum qualquer atendente cria; COLUNA do funil, só o admin.
  if (Number(kanban) === 1 && req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const tag = await CreateService({
    name,
    color,
    companyId,
    kanban,
    pipelineId,
    manterAgentePausado
  });

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit("tag", {
    action: "create",
    tag
  });

  return res.status(200).json(tag);
};

export const kanban = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  // Qual funil. Ausente cai no padrão da empresa — é o que faz a chamada
  // antiga, sem parâmetro, continuar devolvendo o mesmo quadro de sempre.
  const pipelineId = Number(req.query.pipelineId) || null;

  const tags = await KanbanListService({ companyId, pipelineId });

  return res.json({lista:tags});
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const { tagId } = req.params;
  const { companyId } = req.user;

  const tag = await ShowService(tagId, companyId);

  return res.status(200).json(tag);
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const { tagId } = req.params;
  const tagData = req.body;
  const { companyId } = req.user;

  const tag = await UpdateService({ tagData, id: tagId, companyId });

  const io = getIO();
  io.to(`company-${req.user.companyId}-mainchannel`).emit("tag", {
    action: "update",
    tag
  });

  return res.status(200).json(tag);
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { tagId } = req.params;
  const { companyId } = req.user;

  // Apagar COLUNA tira os cards da etapa e leva as automações junto: só admin.
  const alvo = await ShowService(tagId, companyId);
  if (Number(alvo.kanban) === 1 && req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  await DeleteService(tagId, companyId);

  const io = getIO();
  io.to(`company-${req.user.companyId}-mainchannel`).emit("tag", {
    action: "delete",
    tagId
  });

  return res.status(200).json({ message: "Tag deleted" });
};

export const list = async (req: Request, res: Response): Promise<Response> => {
  const { searchParam } = req.query as IndexQuery;
  const { companyId } = req.user;

  const tags = await SimpleListService({ searchParam, companyId });

  return res.json(tags);
};

// PUT /tags/reorder — reordena as colunas do Kanban
// body: { tagIds: [id1, id2, ...] } na nova ordem
export const reorder = async (
  req: Request,
  res: Response
): Promise<Response> => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const { companyId } = req.user;
  const { tagIds } = req.body as { tagIds: number[] };

  if (!Array.isArray(tagIds)) {
    throw new AppError("tagIds deve ser um array", 400);
  }

  for (let i = 0; i < tagIds.length; i++) {
    await Tag.update(
      { position: i },
      { where: { id: tagIds[i], companyId } }
    );
  }

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit("tag", {
    action: "reorder"
  });

  return res.json({ message: "Ordem das colunas atualizada" });
};

export const syncTags = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const data = req.body;
  const { companyId } = req.user;

  const sincronizado = await SyncTagService({ ...data, companyId });

  // Avisa as listas de atendimento que as tags mudaram.
  //
  // Antes daqui não saía evento nenhum: quem estivesse com a tela aberta só
  // veria a mudança recarregando. Passou a importar com a aba Suporte, que se
  // decide justamente pela tag.
  //
  // ATENÇÃO: recarrega pelo ShowTicketService em vez de emitir o que o
  // SyncTagService devolve. Aquele faz `findByPk(id, { include: [Tag] })` — só
  // as tags. Emitir esse objeto entregava um ticket SEM contact, queue, user e
  // whatsapp, e a lista quebrava ao renderizar `ticket.contact.name`
  // (tela preta). O ShowTicketService traz as cinco associações, igual ao que
  // o UpdateTicketService emite.
  if (sincronizado) {
    const ticket = await ShowTicketService(sincronizado.id, companyId);
    const io = getIO();
    io.to(`company-${companyId}-${ticket.status}`)
      .to(`company-${companyId}-notification`)
      .to(salaDeFila(ticket.companyId, ticket.queueId, ticket.status))
      .to(salaDeFila(ticket.companyId, ticket.queueId, "notification"))
      .to(ticket.id.toString())
      .emit(`company-${companyId}-ticket`, {
        action: "update",
        ticket
      });

    return res.json(ticket);
  }

  return res.json(sincronizado);
};

// API externa: atribui uma tag ao atendimento de um contato identificado
// pelo numero.
// Autenticacao (middleware tokenAuth): header "Authorization: Bearer <TOKEN>",
// onde <TOKEN> e o TOKEN DA CONEXAO do WhatsApp (tela de Conexoes). O tokenAuth
// resolve a conexao pelo token e injeta o whatsappId — por isso ele NAO vai na
// URL nem no body.
export const addTagApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { number, tag, color } = req.body as {
    number: string;
    tag: string;
    color?: string;
  };

  const result = await AddTagToContactService({
    whatsappId,
    number,
    tag,
    color
  });

  return res.status(200).json({
    message: result.alreadyTagged
      ? "A tag já estava aplicada a este atendimento"
      : "Tag adicionada com sucesso",
    ticketId: result.ticket.id,
    contact: {
      id: result.contact.id,
      number: result.contact.number,
      name: result.contact.name
    },
    tag: {
      id: result.tag.id,
      name: result.tag.name,
      color: result.tag.color
    }
  });
};

// API externa (token da CONEXÃO via tokenAuth): remove uma tag do atendimento
// de um contato identificado pelo número.
export const removeTagApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { number, tag } = req.body as { number: string; tag: string };

  const result = await RemoveTagFromContactService({
    whatsappId,
    number,
    tag
  });

  return res.status(200).json({
    message: result.removed
      ? "Tag removida com sucesso"
      : "A tag não estava aplicada a este atendimento",
    ticketId: result.ticket.id,
    contact: {
      id: result.contact.id,
      number: result.contact.number,
      name: result.contact.name
    },
    removed: result.removed
  });
};
