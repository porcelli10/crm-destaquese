import { Request, Response } from "express";

import AppError from "../errors/AppError";
import User from "../models/User";
import {
  ConectarMetaCredentialService,
  ListarContasDaCredencialService,
  VincularContaService,
  ListarContasVinculadasService,
  DesvincularContaService
} from "../services/MetaAdsServices/MetaAdAccountServices";

/**
 * `super` não vem no JWT — mesma observação do UserController. Ler do banco é
 * o único jeito de saber, e é o que decide se a pessoa pode vincular uma conta
 * de anúncios a OUTRA empresa.
 */
const carregarPermissoes = async (req: Request) => {
  const { id, profile, companyId } = req.user;

  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const user = await User.findByPk(id);

  return { companyId, isSuper: Boolean(user?.super) };
};

export const conectar = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = await carregarPermissoes(req);
  const { accessToken, label } = req.body;

  const result = await ConectarMetaCredentialService(
    companyId,
    accessToken,
    label
  );

  return res.status(200).json(result);
};

export const contasDaCredencial = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = await carregarPermissoes(req);
  const { credentialId } = req.params;

  const accounts = await ListarContasDaCredencialService(
    Number(credentialId),
    companyId
  );

  return res.status(200).json({ accounts });
};

export const vincular = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, isSuper } = await carregarPermissoes(req);
  const { credentialId, targetCompanyId, adAccountId, name, currency } =
    req.body;

  if (!credentialId || !adAccountId) {
    throw new AppError(
      "Informe a credencial e a conta de anúncios a vincular.",
      400
    );
  }

  const conta = await VincularContaService({
    credentialId: Number(credentialId),
    ownerCompanyId: companyId,
    // Sem destino explícito, vincula à própria empresa — o caso comum.
    targetCompanyId: Number(targetCompanyId || companyId),
    adAccountId: String(adAccountId),
    name,
    currency,
    isSuper
  });

  return res.status(200).json(conta);
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, isSuper } = await carregarPermissoes(req);

  const contas = await ListarContasVinculadasService(companyId, isSuper);

  return res.status(200).json({ accounts: contas });
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, isSuper } = await carregarPermissoes(req);
  const { id } = req.params;

  await DesvincularContaService(Number(id), companyId, isSuper);

  return res.status(200).json({ message: "Conta de anúncios desvinculada" });
};
