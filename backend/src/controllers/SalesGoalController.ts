import { Request, Response } from "express";

import AppError from "../errors/AppError";
import PainelDeMetasService from "../services/SalesGoalServices/PainelDeMetasService";
import SalvarMetasService from "../services/SalesGoalServices/SalvarMetasService";
import { mesAtual, mesValido } from "../helpers/metaDeVenda";

/**
 * GET /sales-goals?month=AAAA-MM — o painel. Admin vê todos (e a venda sem
 * vendedor); os demais veem SÓ a própria linha: quem decide isso é o servidor,
 * não a tela.
 */
export const index = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id, profile } = req.user;
  const pedido = req.query.month;
  if (pedido !== undefined && !mesValido(pedido)) {
    throw new AppError("Mês inválido (use AAAA-MM).", 400);
  }

  const painel = await PainelDeMetasService({
    companyId,
    month: (pedido as string) || mesAtual(),
    userId: Number(id),
    admin: profile === "admin"
  });

  return res.status(200).json(painel);
};

/** PUT /sales-goals { month, goals: [{ userId, valueTarget, countTarget }] } — só admin. */
export const update = async (req: Request, res: Response): Promise<Response> => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
  const { companyId } = req.user;
  const { month, goals } = req.body || {};

  await SalvarMetasService({ companyId, month, goals });

  const painel = await PainelDeMetasService({
    companyId,
    month,
    userId: Number(req.user.id),
    admin: true
  });
  return res.status(200).json(painel);
};
