import { Request, Response } from "express";
import { registrarPresenca } from "../services/KanbanServices/PresencaNoAgendamentoService";

/** POST /kanban/tickets/:ticketId/presence — o botão "Registrar presença". */
export const registrar = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id } = req.user;
  const presenca = await registrarPresenca({
    ticketId: Number(req.params.ticketId),
    companyId,
    userId: Number(id),
    opcao: req.body?.opcao ?? null
  });
  return res.json({
    registradaEm: presenca.em,
    registradaPor: presenca.por,
    via: presenca.via,
    resultado: presenca.resultado ?? null,
    movidoPara: (presenca as any).movidoPara ?? null
  });
};
