import { Request, Response } from "express";

import AppError from "../errors/AppError";
import User from "../models/User";
import MetaConversionConfig from "../models/MetaConversionConfig";
import MetaAdAccount from "../models/MetaAdAccount";
import MetaCredential from "../models/MetaCredential";
import {
  listarPublicos,
  motivoDoErroDePublico
} from "../services/MetaAdsServices/metaAudiencesApi";
import {
  ConectarMetaCredentialService,
  ConectarMetaPorCodigoService,
  ListarContasDaCredencialService,
  VincularContaService,
  ListarContasVinculadasService,
  DesvincularContaService
} from "../services/MetaAdsServices/MetaAdAccountServices";
import ListarLogsDeConversaoService from "../services/MetaAdsServices/ListarLogsDeConversaoService";
import ListConversionEventsService from "../services/MetaAdsServices/ListConversionEventsService";
import {
  MostrarConversionConfigService,
  ListarConversionConfigsService,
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
  const { datasetId, accessToken, active, defaultValue, name, sendMode } = req.body;
  // Rotas novas: POST cria, PUT /:id edita. A antiga (PUT sem id) edita o primeiro.
  const id = req.params.id ? Number(req.params.id) : undefined;
  const criar = req.method === "POST";

  const config = await SalvarConversionConfigService({
    companyId,
    id,
    criar,
    name,
    datasetId,
    accessToken,
    active,
    defaultValue,
    sendMode
  });

  return res.status(200).json(config);
};

export const testConversionConfig = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = await carregarPermissoes(req);
  const { datasetId, accessToken, testEventCode, sendMode } = req.body;
  const id = req.params.id ? Number(req.params.id) : undefined;

  // Sem token no corpo, testa o que já está guardado — é o caso de "isso
  // ainda funciona?" depois de semanas.
  let token = accessToken;
  let dataset = datasetId;
  let modo = sendMode;

  if (!token || !modo) {
    const salvo = await MetaConversionConfig.findOne({
      where: id ? { companyId, id } : { companyId },
      order: [["id", "ASC"]]
    });
    token = token || salvo?.accessToken;
    dataset = dataset || salvo?.datasetId;
    modo = modo || salvo?.sendMode;
  }

  const resultado = await TestarConversionConfigService(dataset, token, {
    companyId,
    testEventCode,
    sendMode: modo
  });

  return res.status(200).json(resultado);
};

export const conversionConfigs = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = await carregarPermissoes(req);

  return res.status(200).json(await ListarConversionConfigsService(companyId));
};

export const conversionLogs = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = await carregarPermissoes(req);
  const { status, pageNumber } = req.query as { status?: string; pageNumber?: string };

  return res
    .status(200)
    .json(await ListarLogsDeConversaoService({ companyId, status, pageNumber }));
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

  const id = req.params.id ? Number(req.params.id) : undefined;
  await RemoverConversionConfigService(companyId, id);

  return res.status(200).json({ message: "Destino de conversões removido" });
};

/**
 * Os públicos personalizados que a conta de anúncios da empresa enxerga.
 *
 * Alimenta o seletor da ação "Enviar para público da Meta" nas automações do
 * Kanban.
 *
 * Devolve `{ publicos, motivo }` e **nunca 500**: quando não dá para listar, a
 * tela escreve o PORQUÊ em vez de mostrar um seletor vazio. "Conecte a
 * integração de Anúncios", "o token não tem `ads_management`" e "a conta não
 * aceitou os Termos de Públicos Personalizados" pedem ações diferentes, e um
 * campo em branco não distingue nenhuma delas.
 */
export const customAudiences = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;

  /*
   * A conta vinculada vem primeiro porque a credencial pode ser de OUTRA
   * empresa — a Destaque-se rodando anúncios para o cliente. Mesma ordem do
   * `SendTicketConversionService` e do serviço de envio.
   */
  const conta = await MetaAdAccount.findOne({
    where: { companyId, active: true },
    include: [{ model: MetaCredential }],
    order: [["id", "ASC"]]
  });

  const credential =
    (conta as any)?.credential ||
    (await MetaCredential.findOne({ where: { companyId } }));

  if (!credential?.accessToken) {
    return res.json({
      publicos: [],
      motivo:
        "Conecte a integração de Anúncios da Meta para escolher um público."
    });
  }

  let adAccountId: string | undefined = (conta as any)?.adAccountId;

  /*
   * Sem conta VINCULADA no CRM, pergunta à Meta qual o token enxerga. É o
   * estado real de hoje na empresa 1: o token está conectado e nenhuma conta
   * foi vinculada — exigir o vínculo aqui deixaria o seletor vazio sem que
   * nada estivesse errado.
   */
  if (!adAccountId) {
    try {
      const contas = await ListarContasDaCredencialService(
        credential.id,
        credential.companyId
      );
      adAccountId = contas[0]?.adAccountId;
    } catch (err) {
      return res.json({ publicos: [], motivo: motivoDoErroDePublico(err) });
    }
  }

  if (!adAccountId) {
    return res.json({
      publicos: [],
      motivo: "Nenhuma conta de anúncios visível para este token."
    });
  }

  try {
    const publicos = await listarPublicos(credential.accessToken, adAccountId);
    return res.json({ publicos, adAccountId });
  } catch (err) {
    return res.json({ publicos: [], motivo: motivoDoErroDePublico(err) });
  }
};
