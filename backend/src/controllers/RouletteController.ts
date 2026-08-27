import { Request, Response } from "express";

import AppError from "../errors/AppError";
import {
  ListRoulettesService,
  ShowRouletteService,
  CreateRouletteService,
  UpdateRouletteService,
  DeleteRouletteService,
  ListSpinsService
} from "../services/RouletteServices/RouletteAdminServices";
import {
  ConsultarCupomService,
  RedeemCouponService
} from "../services/RouletteServices/CupomServices";

/**
 * Montar campanha é configuração da empresa: só admin escreve.
 *
 * **RESGATAR CUPOM NÃO PASSA POR AQUI**, e isso é decisão, não descuido: quem
 * está no balcão com o cliente na frente é o atendente. Exigir admin para
 * entregar um brinde faria o cupom ser validado no olho, que é o mesmo que não
 * ter cupom. É a mesma régua que deixa qualquer atendente marcar compromisso na
 * agenda enquanto só o admin conecta a conta.
 */
const somenteAdmin = (req: Request): void => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  somenteAdmin(req);
  const { companyId } = req.user;
  return res.status(200).json(await ListRoulettesService(companyId));
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  somenteAdmin(req);
  const { companyId } = req.user;
  const { rouletteId } = req.params;
  return res
    .status(200)
    .json(await ShowRouletteService(Number(rouletteId), companyId));
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  somenteAdmin(req);
  const { companyId } = req.user;
  return res.status(200).json(await CreateRouletteService(req.body, companyId));
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  somenteAdmin(req);
  const { companyId } = req.user;
  const { rouletteId } = req.params;
  return res
    .status(200)
    .json(await UpdateRouletteService(Number(rouletteId), req.body, companyId));
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  somenteAdmin(req);
  const { companyId } = req.user;
  const { rouletteId } = req.params;
  await DeleteRouletteService(Number(rouletteId), companyId);
  return res.status(200).json({ message: "Roleta removida" });
};

export const spins = async (req: Request, res: Response): Promise<Response> => {
  somenteAdmin(req);
  const { companyId } = req.user;
  const { rouletteId, status, searchParam, pageNumber } = req.query as any;

  return res.status(200).json(
    await ListSpinsService({
      companyId,
      rouletteId: rouletteId ? Number(rouletteId) : undefined,
      status,
      searchParam,
      pageNumber
    })
  );
};

/* ------------------------------------------------------------------ *
 *  O balcão: qualquer atendente
 * ------------------------------------------------------------------ */

export const showCoupon = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;
  const { code } = req.params;
  return res.status(200).json(await ConsultarCupomService(code, companyId));
};

export const redeemCoupon = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, id } = req.user;
  const { code } = req.params;
  return res
    .status(200)
    .json(await RedeemCouponService(code, companyId, Number(id)));
};
