import { Request, Response } from "express";
import AppError from "../errors/AppError";
import { getIO } from "../libs/socket";
import ReiniciarTesteService from "../services/TicketServices/ReiniciarTesteService";

/*
 * "Testar como cliente novo" — zera o agente de IA e apaga os atendimentos do
 * contato (ver o service). Só admin: apaga histórico, e o dono da loja é quem
 * testa. O atendente comum nem vê o item no menu (`rules.js`), mas a regra
 * precisa valer aqui também.
 */
export const reiniciar = async (
  req: Request,
  res: Response
): Promise<Response> => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
  const { ticketId } = req.params;
  const { companyId } = req.user;

  const r = await ReiniciarTesteService(ticketId, companyId);

  // As telas abertas tiram os cards/linhas na hora — o mesmo aviso do
  // "Deletar" do TicketController.
  const io = getIO();
  r.ticketIds.forEach(id => {
    io.to(String(id))
      .to(`company-${companyId}-notification`)
      .to(`company-${companyId}-open`)
      .to(`company-${companyId}-pending`)
      .to(`company-${companyId}-closed`)
      .emit(`company-${companyId}-ticket`, { action: "delete", ticketId: id });
  });

  return res.json(r);
};
