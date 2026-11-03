import { Request, Response } from "express";

import AppError from "../errors/AppError";
import {
  createEntry,
  updateEntry,
  deleteEntry,
  settleEntry,
  listEntries,
  summary
} from "../services/FinancialServices/FinancialEntryServices";
import DreService from "../services/FinancialServices/DreService";
import {
  previaDoDia,
  fecharDia,
  fechamentosDoMes,
  apagarFechamento,
  lerPadroes,
  salvarPadroes
} from "../services/FinancialServices/FechamentoDeCaixaService";
import EnviarCobrancaService from "../services/FinancialServices/EnviarCobrancaService";
import PreviaDaCobrancaService from "../services/FinancialServices/PreviaDaCobrancaService";
import EnviarCobrancaAvulsaService from "../services/FinancialServices/EnviarCobrancaAvulsaService";
import {
  obterMensagemDeCobranca,
  salvarMensagemDeCobranca,
  MENSAGEM_PADRAO
} from "../services/FinancialServices/CobrancaSettingsService";
import { VARIAVEIS_DE_COBRANCA } from "../helpers/mensagemDeCobranca";
import AppErrorDre from "../errors/AppError";
import CriarCobrancaService from "../services/FinancialServices/CriarCobrancaService";

type Query = {
  type?: string;
  situation?: string;
  category?: string;
  searchParam?: string;
  dateFrom?: string;
  dateTo?: string;
  pageNumber?: string;
  pageSize?: string;
};

const filtro = (req: Request) => {
  const { type, situation, category, searchParam, dateFrom, dateTo, pageNumber, pageSize } =
    req.query as Query;
  return {
    companyId: req.user.companyId,
    type,
    situation,
    category,
    searchParam,
    dateFrom,
    dateTo,
    pageNumber,
    pageSize
  };
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  return res.json(await listEntries(filtro(req)));
};

// GET /finance/summary — os quatro números do período, do MESMO filtro da lista
export const overview = async (
  req: Request,
  res: Response
): Promise<Response> => {
  return res.json(await summary(filtro(req)));
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const entry = await createEntry(
    req.body,
    req.user.companyId,
    Number(req.user.id)
  );
  return res.status(200).json(entry);
};

export const update = async (req: Request, res: Response): Promise<Response> => {
  const entry = await updateEntry(req.params.id, req.body, req.user.companyId);
  return res.status(200).json(entry);
};

// PUT /finance/:id/settle — baixa (ou desfaz) o pagamento
export const settle = async (req: Request, res: Response): Promise<Response> => {
  const { paidAt, paymentMethod } = req.body;
  const entry = await settleEntry(
    req.params.id,
    req.user.companyId,
    paidAt ?? null,
    paymentMethod
  );
  return res.status(200).json(entry);
};

// Apagar dinheiro é estrutural: só admin.
export const remove = async (req: Request, res: Response): Promise<Response> => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  await deleteEntry(req.params.id, req.user.companyId);
  return res.status(200).json({ message: "Lançamento removido" });
};

/*
 * GET /finance/dre — receitas e despesas por categoria, com comparacao.
 *
 * Admin: para onde foi o dinheiro da loja nao e numero para a equipe toda ver,
 * mesma regua do Dashboard, Relatorios e Margem.
 */
export const dre = async (req: Request, res: Response): Promise<Response> => {
  if (req.user.profile !== "admin") {
    throw new AppErrorDre("ERR_NO_PERMISSION", 403);
  }

  const { dateFrom, dateTo, regime } = req.query as any;

  if (!dateFrom || !dateTo) {
    throw new AppErrorDre("ERR_DRE_PERIOD_REQUIRED");
  }

  return res.json(
    await DreService({ companyId: req.user.companyId, dateFrom, dateTo, regime })
  );
};

/**
 * Cobra o lancamento pelos canais escolhidos.
 * POST /finance/:id/charge
 */
export const charge = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, id: userId } = req.user;
  const { id } = req.params;
  const { canais, mensagem, whatsappId, template } = req.body;

  const resultado = await EnviarCobrancaService({
    entryId: id,
    companyId,
    userId: Number(userId),
    canais: canais || {},
    mensagem,
    whatsappId: whatsappId ? Number(whatsappId) : null,
    template: template || null
  });

  return res.json(resultado);
};

/**
 * O modelo de mensagem da empresa.
 * GET|PUT /finance/charge-settings
 */
export const chargeSettings = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;

  return res.json({
    mensagem: await obterMensagemDeCobranca(companyId),
    padrao: MENSAGEM_PADRAO,
    variaveis: VARIAVEIS_DE_COBRANCA
  });
};

export const updateChargeSettings = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  // Mesma regua dos avisos de O.S.: o texto vale para a loja inteira.
  if (profile !== "admin") throw new AppError("ERR_NO_PERMISSION", 403);

  const mensagem = await salvarMensagemDeCobranca(
    companyId,
    req.body?.mensagem || ""
  );

  return res.json({ mensagem, padrao: MENSAGEM_PADRAO, variaveis: VARIAVEIS_DE_COBRANCA });
};

/**
 * A previa da cobranca, dirigida pelo contato. Serve os dois caminhos: a linha
 * do Caixa e a cobranca avulsa.
 * GET /finance/charge-preview
 */
export const chargePreview = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;
  const { contactId, whatsappId, mensagem, valor, vencimento, descricao } =
    req.query as any;

  if (!contactId) throw new AppError("Escolha o cliente a cobrar.", 400);

  const previa = await PreviaDaCobrancaService({
    companyId,
    contactId: Number(contactId),
    whatsappId: whatsappId ? Number(whatsappId) : null,
    mensagem: mensagem || null,
    valor: valor ?? null,
    vencimento: vencimento || null,
    descricao: descricao || null
  });

  return res.json(previa);
};

/**
 * Cobra um cliente sem lancamento previo.
 * POST /finance/charge
 */
export const standaloneCharge = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, id: userId } = req.user;
  const {
    contactId,
    canais,
    mensagem,
    whatsappId,
    template,
    lancarNoCaixa,
    valor,
    vencimento,
    descricao
  } = req.body;

  const resultado = await EnviarCobrancaAvulsaService({
    companyId,
    userId: Number(userId),
    contactId: Number(contactId),
    canais: canais || {},
    mensagem,
    whatsappId: whatsappId ? Number(whatsappId) : null,
    template: template || null,
    /*
     * Ausente vale LIGADO: um cliente antigo que nao conheca o campo nao pode
     * deixar de registrar a divida no Caixa em silencio. So o `false` explicito
     * desliga — mesma regua do `assignmentAlert` e do `closeReasonRequired`.
     */
    lancarNoCaixa: lancarNoCaixa !== false,
    valor,
    vencimento,
    descricao
  });

  return res.json(resultado);
};

/**
 * POST /finance/charges
 *
 * Cria a conta a receber JUNTO com o cliente (nome, telefone, e-mail). É o que
 * permite registrar uma cobrança de quem ainda não está no CRM — ou completar o
 * e-mail de quem está — sem sair da tela de Cobranças.
 */
export const createCharge = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, id: userId } = req.user;

  const { contactId, nome, telefone, email, valor, vencimento, descricao, categoria } =
    req.body || {};

  const entry = await CriarCobrancaService({
    companyId,
    userId: Number(userId),
    contactId: contactId ? Number(contactId) : null,
    nome,
    telefone,
    email,
    valor,
    vencimento,
    descricao,
    categoria
  });

  return res.status(201).json(entry);
};

/*
 * Fechamento do caixa do dia. Qualquer usuário fecha (é quem está no balcão);
 * mudar os percentuais padrão e apagar um fechamento é admin.
 */
export const cashClosingPreview = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  return res.json(await previaDoDia(companyId, String(req.query.date || "")));
};

export const cashClosingSave = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id } = req.user;
  return res.json(await fecharDia(companyId, Number(id) || null, req.body));
};

export const cashClosingList = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  return res.json(await fechamentosDoMes(companyId, String(req.query.month || "")));
};

export const cashClosingRemove = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, profile } = req.user;
  if (profile !== "admin") throw new AppError("ERR_NO_PERMISSION", 403);
  await apagarFechamento(companyId, Number(req.params.closingId));
  return res.status(204).send();
};

export const cashClosingSettings = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  return res.json(await lerPadroes(companyId));
};

export const cashClosingSettingsSave = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, profile } = req.user;
  if (profile !== "admin") throw new AppError("ERR_NO_PERMISSION", 403);
  return res.json(await salvarPadroes(companyId, req.body));
};
