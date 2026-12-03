import { Request, Response } from "express";
import AppError from "../errors/AppError";
import { usuarioVeTodas } from "../helpers/podeVerTodasAsConversas";
import {
  adicionarParticipante,
  listarParticipantes,
  participantesLigado,
  removerParticipante
} from "../services/TicketServices/ParticipantesDoTicketService";

const idValido = (v: any): number => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new AppError("ERR_INVALID_ID", 400);
  return n;
};

const quemPede = async (req: Request) => ({
  id: Number(req.user.id),
  profile: req.user.profile,
  veTodas: await usuarioVeTodas(req.user)
});

/** GET /tickets/:ticketId/participants — lista e se a opção está ligada. */
export const index = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const ticketId = idValido(req.params.ticketId);
  const [participantes, ativo] = await Promise.all([
    listarParticipantes(ticketId, companyId),
    participantesLigado(companyId)
  ]);
  return res.json({ ativo, participantes });
};

/** POST /tickets/:ticketId/participants { userId } */
export const store = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const ticketId = idValido(req.params.ticketId);
  const userId = idValido(req.body?.userId);
  const resultado = await adicionarParticipante({
    ticketId,
    companyId,
    userId,
    quem: await quemPede(req)
  });
  return res.status(resultado.jaEra ? 200 : 201).json(resultado);
};

/** DELETE /tickets/:ticketId/participants/:userId */
export const remove = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const ticketId = idValido(req.params.ticketId);
  const userId = idValido(req.params.userId);
  const resultado = await removerParticipante({
    ticketId,
    companyId,
    userId,
    quem: await quemPede(req)
  });
  return res.json(resultado);
};
