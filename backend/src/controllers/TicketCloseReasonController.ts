import { Request, Response } from "express";

import AppError from "../errors/AppError";
import ListTicketCloseReasonsService from "../services/TicketCloseReasonServices/ListTicketCloseReasonsService";
import CreateTicketCloseReasonService from "../services/TicketCloseReasonServices/CreateTicketCloseReasonService";
import UpdateTicketCloseReasonService from "../services/TicketCloseReasonServices/UpdateTicketCloseReasonService";
import DeleteTicketCloseReasonService from "../services/TicketCloseReasonServices/DeleteTicketCloseReasonService";
import SeedTicketCloseReasonsService from "../services/TicketCloseReasonServices/SeedTicketCloseReasonsService";
import TravaDaRaiaAoFinalizarService from "../services/TicketServices/TravaDaRaiaAoFinalizarService";
import ColunaDeFechamentoAoFinalizarService from "../services/TicketServices/ColunaDeFechamentoAoFinalizarService";

/**
 * Cadastrar motivo é configuração da empresa, então só admin escreve. LER é de
 * todo mundo: quem finaliza atendimento é o atendente, e sem a lista o modal de
 * finalizar não teria o que mostrar.
 */
const somenteAdmin = (req: Request): void => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  // A tela de cadastro pede os inativos junto (é lá que se reativa um motivo);
  // o modal de finalizar, não. Ver inativo não é escrita, mas é ruído para quem
  // só quer fechar um atendimento.
  const incluirInativos = req.query.all === "true";
  if (incluirInativos) somenteAdmin(req);

  const lista = await ListTicketCloseReasonsService({
    companyId,
    incluirInativos
  });

  // O modal de finalizar manda o `ticketId`: a mesma ida responde se o card
  // ainda está na raia "Em aberto" e precisa ir para uma coluna antes.
  const { ticketId } = req.query;
  const raia = ticketId
    ? await TravaDaRaiaAoFinalizarService({
        companyId,
        ticketId: String(ticketId)
      })
    : null;

  // E para onde o card iria se fosse fechado: é o que a caixa "Mover para a
  // coluna de fechamento" do modal oferece. Nulo = não há o que oferecer.
  const fechamento = ticketId
    ? await ColunaDeFechamentoAoFinalizarService({
        companyId,
        ticketId: String(ticketId)
      })
    : null;

  return res.status(200).json({ ...lista, raia, fechamento });
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  somenteAdmin(req);

  const { companyId } = req.user;
  const { name, outcome } = req.body;

  const reason = await CreateTicketCloseReasonService({
    companyId,
    name,
    outcome
  });

  return res.status(201).json(reason);
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  somenteAdmin(req);

  const { companyId } = req.user;
  const { reasonId } = req.params;
  const { name, active, position, outcome } = req.body;

  const reason = await UpdateTicketCloseReasonService({
    companyId,
    reasonId,
    name,
    active,
    position,
    outcome
  });

  return res.status(200).json(reason);
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  somenteAdmin(req);

  const { companyId } = req.user;
  const { reasonId } = req.params;

  // DESATIVA, não apaga — ver o serviço para o porquê.
  const reason = await DeleteTicketCloseReasonService({ companyId, reasonId });

  return res.status(200).json(reason);
};

export const seed = async (req: Request, res: Response): Promise<Response> => {
  somenteAdmin(req);

  const { companyId } = req.user;

  // Devolve criados E pulados: um "pronto!" depois de não criar nada leria como
  // sucesso e deixaria o admin procurando o que mudou.
  const resultado = await SeedTicketCloseReasonsService({ companyId });

  return res.status(200).json(resultado);
};
