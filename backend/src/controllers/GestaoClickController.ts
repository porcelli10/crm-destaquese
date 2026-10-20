import { Request, Response } from "express";
import AppError from "../errors/AppError";
import * as GestaoClickIntegrationService from "../services/GestaoClickServices/GestaoClickIntegrationService";
import { BASE_PADRAO } from "../services/GestaoClickServices/gestaoClickClient";

/* Só admin, inclusive para ler: os tokens leem e escrevem o cadastro da loja. */
const exigirAdmin = (req: Request): void => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
};

/** GET /gestaoclick-integration */
export const index = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json({
    integracao: await GestaoClickIntegrationService.mostrar(req.user.companyId),
    basePadrao: BASE_PADRAO
  });
};

/** PUT /gestaoclick-integration */
export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const {
    baseUrl,
    accessToken,
    secretToken,
    active,
    cadastrarLeads,
    abrirOs,
    osSituacaoInicialId,
    osVendedorId
  } = req.body || {};
  return res.json(
    await GestaoClickIntegrationService.salvar({
      companyId: req.user.companyId,
      baseUrl,
      accessToken,
      secretToken,
      active,
      cadastrarLeads,
      abrirOs,
      osSituacaoInicialId,
      osVendedorId
    })
  );
};

/** DELETE /gestaoclick-integration */
export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  await GestaoClickIntegrationService.remover(req.user.companyId);
  return res.json({ ok: true });
};

/** POST /gestaoclick-integration/test */
export const test = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json(
    await GestaoClickIntegrationService.testar(req.user.companyId)
  );
};

/** GET /gestaoclick-integration/opcoes — situações de O.S. e funcionários. */
export const opcoes = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json(await GestaoClickIntegrationService.opcoesDaOs(req.user.companyId));
};
