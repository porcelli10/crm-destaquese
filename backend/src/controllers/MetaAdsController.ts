import { Request, Response } from "express";

import AppError from "../errors/AppError";
import User from "../models/User";
import MetaConversionConfig from "../models/MetaConversionConfig";
import {
  ConectarMetaCredentialService,
  ConectarMetaPorCodigoService,
  ListarContasDaCredencialService,
  VincularContaService,
  ListarContasVinculadasService,
  DesvincularContaService
} from "../services/MetaAdsServices/MetaAdAccountServices";
import ListConversionEventsService from "../services/MetaAdsServices/ListConversionEventsService";
import {
  MostrarConversionConfigService,
  SalvarConversionConfigService,
  TestarConversionConfigService,
  RemoverConversionConfigService
} from "../services/MetaAdsServices/MetaConversionConfigServices";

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

/**
 * Autorização pelo popup do Facebook. O cliente nunca vê um token: autoriza no
 * popup e o backend troca o `code` por acesso. Mesmo app e mesmo mecanismo do
 * Embedded Signup do WhatsApp — muda só quais permissões a configuração de
 * login pede.
 */
export const oauth = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = await carregarPermissoes(req);
  const { code, label } = req.body;

  const result = await ConectarMetaPorCodigoService(companyId, code, label);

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

// ---- Destino das conversões (dataset + token do Gerenciador de Eventos) ----

export const conversionConfig = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = await carregarPermissoes(req);

  const config = await MostrarConversionConfigService(companyId);

  return res.status(200).json(config);
};

export const saveConversionConfig = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = await carregarPermissoes(req);
  const { datasetId, accessToken, active } = req.body;

  const config = await SalvarConversionConfigService({
    companyId,
    datasetId,
    accessToken,
    active
  });

  return res.status(200).json(config);
};

export const testConversionConfig = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = await carregarPermissoes(req);
  const { datasetId, accessToken } = req.body;

  // Sem token no corpo, testa o que já está guardado — é o caso de "isso
  // ainda funciona?" depois de semanas.
  let token = accessToken;
  let dataset = datasetId;

  if (!token) {
    const salvo = await MetaConversionConfig.findOne({ where: { companyId } });
    token = salvo?.accessToken;
    dataset = dataset || salvo?.datasetId;
  }

  const resultado = await TestarConversionConfigService(dataset, token);

  return res.status(200).json(resultado);
};

export const conversionEvents = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = await carregarPermissoes(req);
  const { status, pageNumber } = req.query as {
    status?: string;
    pageNumber?: string;
  };

  const resultado = await ListConversionEventsService({
    companyId,
    status,
    pageNumber
  });

  return res.status(200).json(resultado);
};

export const removeConversionConfig = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = await carregarPermissoes(req);

  await RemoverConversionConfigService(companyId);

  return res.status(200).json({ message: "Destino de conversões removido" });
};
