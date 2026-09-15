import { Request, Response } from "express";
import AppError from "../errors/AppError";
import MoveKanbanCardService from "../services/TicketServices/MoveKanbanCardService";
import GetKanbanLeadService from "../services/TicketServices/GetKanbanLeadService";
import CriarCardNoKanbanService from "../services/TicketServices/CriarCardNoKanbanService";

/**
 * API externa (autenticada pelo token da CONEXÃO via tokenAuth): move um card
 * (ticket) para uma coluna do pipeline (tag kanban).
 *
 * POST /api/kanban/move
 * headers: Authorization: Bearer <TOKEN DA CONEXÃO>
 * body: { number?, ticketId?, column?, tagId? }
 *   - identifica o card por ticketId ou pelo número (atendimento ativo)
 *   - identifica a coluna por nome (column) ou tagId; column "Em aberto"
 *     tira o card do funil (raia padrão), que não é etiqueta
 */
export const moveViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { number, ticketId, column, tagId } = req.body as {
    number?: string;
    ticketId?: number;
    column?: string;
    tagId?: number;
  };

  const { ticket, column: target } = await MoveKanbanCardService({
    whatsappId,
    number,
    ticketId,
    column,
    tagId
  });

  return res.status(200).json({
    message: target ? "Card movido com sucesso" : "Card tirado do funil (Em aberto)",
    ticketId: ticket.id,
    column: target ? { id: target.id, name: target.name } : null
  });
};

/**
 * API externa (token da CONEXÃO): puxa as informações do lead (card).
 *
 * GET /api/kanban/lead?number=... | ?ticketId=...
 * headers: Authorization: Bearer <TOKEN DA CONEXÃO>
 * retorna: { id, column, number, name }
 */
export const getLeadViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { number, ticketId } = req.query as {
    number?: string;
    ticketId?: string;
  };

  const lead = await GetKanbanLeadService({
    whatsappId,
    number,
    ticketId: ticketId ? Number(ticketId) : undefined
  });

  return res.status(200).json(lead);
};

/**
 * API externa (token da CONEXÃO): CRIA um card no Kanban — contato,
 * atendimento e coluna de uma vez. É o passo anterior ao `/api/kanban/move`,
 * que só move o que já existe.
 *
 * POST /api/kanban/card
 * headers: Authorization: Bearer <TOKEN DA CONEXÃO>
 * body: { number, name?, email?, column? | tagId?, pipeline? | pipelineId?,
 *         value?, fields? }
 *   - number: telefone com DDD (o 55 é acrescentado quando falta)
 *   - column/tagId: coluna de destino; sem ela o card nasce na raia padrão
 *   - pipeline/pipelineId: funil; sem ele vale o da conexão
 *   - fields: { "Origem": "Site" } ou [{ name, value }]
 * retorna: { ticketId, uuid, contactId, jaExistia, column, pipelineId }
 */
export const createViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const {
    number,
    name,
    email,
    column,
    tagId,
    pipeline,
    pipelineId,
    value,
    fields
  } = req.body as {
    number?: string;
    name?: string;
    email?: string;
    column?: string;
    tagId?: number;
    pipeline?: string;
    pipelineId?: number;
    value?: number | string;
    fields?: Record<string, unknown> | { name: string; value: unknown }[];
  };

  if (!number) {
    throw new AppError("Informe o número (number) do lead", 400);
  }

  const resultado = await CriarCardNoKanbanService({
    whatsappId,
    number: String(number),
    name,
    email,
    column,
    tagId,
    pipeline,
    pipelineId,
    value,
    fields
  });

  return res.status(resultado.jaExistia ? 200 : 201).json({
    message: resultado.jaExistia
      ? "Card já existia e foi atualizado"
      : "Card criado com sucesso",
    ticketId: resultado.ticket.id,
    uuid: resultado.ticket.uuid,
    contactId: resultado.contactId,
    jaExistia: resultado.jaExistia,
    column: resultado.column,
    pipelineId: resultado.pipelineId
  });
};
