import { Request, Response } from "express";

import AppError from "../errors/AppError";
import User from "../models/User";
import SmsBalance from "../models/SmsBalance";
import SmsTransaction from "../models/SmsTransaction";
import SmsOptOut from "../models/SmsOptOut";
import Company from "../models/Company";
import { contarSms } from "../helpers/smsSegments";
import {
  obterOuCriarSaldo,
  consumoDeHoje
} from "../services/SmsServices/SmsBalanceService";
import {
  descadastrar,
  recadastrar,
  normalizar
} from "../services/SmsServices/SmsOptOutService";
import {
  smsConfigurado,
  obterProvedor,
  podeEnviarSms
} from "../services/SmsServices/smsProvider";
import SendSmsService from "../services/SmsServices/SendSmsService";
import * as SmsIntegrationService from "../services/SmsServices/SmsIntegrationService";

/**
 * Saldo, extrato e descadastro de SMS.
 *
 * Duas plateias em um controller só, e a divisão é rígida:
 *
 * - **A empresa** vê o próprio saldo, o próprio extrato e administra os
 *   próprios descadastros. Nunca credita.
 * - **A Destaque-se (super admin)** credita, liga o SMS para a empresa e
 *   define o teto diário. É o interruptor comercial da revenda.
 *
 * Quem credita não pode ser a empresa: crédito é dinheiro, e na etapa 1 quem
 * recebe o pagamento é a Destaque-se, por fora do sistema.
 */

const exigirAdmin = async (req: Request) => {
  const { id, profile, companyId } = req.user;

  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const user = await User.findByPk(id);

  return { userId: Number(id), companyId, isSuper: Boolean(user?.super) };
};

const exigirSuper = async (req: Request) => {
  const perm = await exigirAdmin(req);

  if (!perm.isSuper) {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  return perm;
};

/** Saldo da empresa + o que ela precisa saber para montar uma campanha. */
export const saldo = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;

  const registro = await obterOuCriarSaldo(companyId);
  const usadoHoje = await consumoDeHoje(companyId);

  /*
   * Quem decide se da para montar campanha por SMS e o SERVIDOR.
   *
   * A regua tem tres partes (conta propria, interruptor da revenda,
   * provedor que envia de verdade) e calcula-la na tela faria a regra
   * existir em dois lugares. No dia em que discordassem, o usuario veria o
   * canal travado sem saber por que. E a mesma decisao do `required` dos
   * motivos de finalizacao, que sai junto da lista.
   */
  const envio = await podeEnviarSms(companyId);

  return res.json({
    balance: registro.balance,
    dailyLimit: registro.dailyLimit,
    usedToday: usadoHoje,
    senderName: registro.senderName,
    enabled: registro.enabled,
    // Se o provedor não está configurado no servidor, nada sai — e a tela
    // precisa dizer isso em vez de deixar montar a campanha e falhar depois.
    providerReady: smsConfigurado(),
    /*
     * `providerName` passou a ser o provedor DESTA empresa, e nao o da
     * plataforma: com a conta do cliente, o da plataforma nao atende
     * ninguem, e dizer o nome dele na tela seria informacao errada.
     */
    providerName: envio.provedor,
    /** o da plataforma, que so atende quem nao tem conta propria */
    platformProviderName: obterProvedor().nome,
    podeEnviar: envio.podeEnviar,
    contaDoCliente: envio.contaDoCliente,
    motivoSms: envio.motivo || null
  });
};

export const extrato = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;
  const { pageNumber = "1" } = req.query as { pageNumber?: string };

  const limit = 30;
  const offset = limit * (Number(pageNumber) - 1);

  const { count, rows } = await SmsTransaction.findAndCountAll({
    where: { companyId },
    limit,
    offset,
    order: [["createdAt", "DESC"]]
  });

  return res.json({
    transactions: rows,
    count,
    hasMore: count > offset + rows.length
  });
};

/**
 * Quantos segmentos uma mensagem consome.
 *
 * Existe como rota para que a conta tenha UMA implementação: a que cobra é
 * esta mesma. Um contador só no frontend divergiria do backend, e a divergência
 * apareceria como "a tela disse 1 SMS e vieram 2 na fatura" — que é
 * exatamente o tipo de erro que ninguém consegue provar depois.
 */
export const previa = async (req: Request, res: Response): Promise<Response> => {
  const { text, contacts } = req.body as { text: string; contacts?: number };

  const contagem = contarSms(text || "");
  const destinatarios = Number(contacts) > 0 ? Number(contacts) : 0;

  return res.json({
    ...contagem,
    contacts: destinatarios,
    totalSegments: contagem.segmentos * destinatarios
  });
};

/**
 * Envio avulso: um número, uma mensagem.
 *
 * Passa pelo MESMO `SendSmsService` da campanha, e é isso que importa aqui:
 * descadastro conferido, débito antes do envio, estorno se o provedor recusar
 * e a linha no extrato. Um caminho de envio "simples" que pulasse essas etapas
 * seria a porta pela qual o saldo fica negativo e um número descadastrado
 * volta a receber.
 *
 * Admin apenas: cada clique gasta crédito que a empresa comprou.
 */
export const enviar = async (req: Request, res: Response): Promise<Response> => {
  await exigirAdmin(req);
  const { companyId } = req.user;
  const { number, text } = req.body as { number: string; text: string };

  if (!normalizar(number)) {
    throw new AppError("Informe um número válido.", 400);
  }

  if (!String(text || "").trim()) {
    throw new AppError("Escreva a mensagem.", 400);
  }

  const resultado = await SendSmsService({
    companyId,
    numero: number,
    texto: text,
    origem: "envio avulso"
  });

  // 200 mesmo na recusa, com o motivo no corpo: a tela precisa distinguir
  // "sem saldo" de "descadastrado" de "o provedor recusou", e um 4xx genérico
  // transformaria os três na mesma mensagem inútil.
  return res.status(200).json(resultado);
};

/* ------------------------------------------------------------------ */
/* Descadastro (a empresa administra a própria lista)                   */
/* ------------------------------------------------------------------ */

export const listarDescadastros = async (
  req: Request,
  res: Response
): Promise<Response> => {
  await exigirAdmin(req);
  const { companyId } = req.user;

  const registros = await SmsOptOut.findAll({
    where: { companyId },
    order: [["createdAt", "DESC"]],
    limit: 500
  });

  return res.json({ optOuts: registros });
};

export const criarDescadastro = async (
  req: Request,
  res: Response
): Promise<Response> => {
  await exigirAdmin(req);
  const { companyId } = req.user;
  const { number, reason } = req.body as { number: string; reason?: string };

  if (!normalizar(number)) {
    throw new AppError("Informe um número válido.", 400);
  }

  const registro = await descadastrar({
    numero: number,
    companyId,
    source: "manual",
    reason
  });

  return res.status(201).json(registro);
};

export const removerDescadastro = async (
  req: Request,
  res: Response
): Promise<Response> => {
  await exigirAdmin(req);
  const { companyId } = req.user;
  const { number } = req.params;

  await recadastrar({ numero: number, companyId });

  return res.status(200).json({ message: "Número reativado." });
};

/* ------------------------------------------------------------------ */
/* Painel da Destaque-se (super admin)                                  */
/* ------------------------------------------------------------------ */

/** Consumo por empresa — para ver quem está disparando o quê. */
export const painel = async (
  req: Request,
  res: Response
): Promise<Response> => {
  await exigirSuper(req);

  const saldos = await SmsBalance.findAll({
    include: [{ model: Company, attributes: ["id", "name"] }],
    order: [["companyId", "ASC"]]
  });

  const linhas = await Promise.all(
    saldos.map(async s => ({
      companyId: s.companyId,
      companyName: (s as any).company?.name || null,
      balance: s.balance,
      dailyLimit: s.dailyLimit,
      usedToday: await consumoDeHoje(s.companyId),
      senderName: s.senderName,
      enabled: s.enabled
    }))
  );

  return res.json({ companies: linhas });
};

export const configurarEmpresa = async (
  req: Request,
  res: Response
): Promise<Response> => {
  await exigirSuper(req);
  const { companyId } = req.params;
  const { enabled, dailyLimit, senderName } = req.body as {
    enabled?: boolean;
    dailyLimit?: number;
    senderName?: string | null;
  };

  const saldoEmpresa = await obterOuCriarSaldo(Number(companyId));

  await saldoEmpresa.update({
    ...(enabled === undefined ? {} : { enabled: Boolean(enabled) }),
    ...(dailyLimit === undefined
      ? {}
      : { dailyLimit: Math.max(0, Number(dailyLimit) || 0) }),
    ...(senderName === undefined ? {} : { senderName: senderName || null })
  });

  return res.json({
    companyId: saldoEmpresa.companyId,
    balance: saldoEmpresa.balance,
    dailyLimit: saldoEmpresa.dailyLimit,
    senderName: saldoEmpresa.senderName,
    enabled: saldoEmpresa.enabled
  });
};

/** Bloqueio global de um número, para proteger a conta master. */
export const bloquearGlobalmente = async (
  req: Request,
  res: Response
): Promise<Response> => {
  await exigirSuper(req);
  const { number, reason } = req.body as { number: string; reason?: string };

  if (!normalizar(number)) {
    throw new AppError("Informe um número válido.", 400);
  }

  const registro = await descadastrar({
    numero: number,
    companyId: null,
    source: "global",
    reason
  });

  return res.status(201).json(registro);
};

/* ------------------------------------------------------------------ *
 * A conta de SMS do PRÓPRIO cliente (BYOA)
 *
 * O dinheiro não passa pela Destaque-se: a empresa contrata o provedor, paga
 * direto a ele, e o CRM só envia com a credencial dela. Por isso não há aqui
 * saldo, recarga nem conciliação — só conectar, testar e ver o saldo que o
 * provedor informa.
 * ------------------------------------------------------------------ */

export const mostrarIntegracao = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  /*
   * O endereço do webhook só sai para admin: o token está dentro dele, e
   * quem o tem forja status de entrega. Esta rota pede só `isAuth` — a
   * mesma exposição que a URL do webhook de automação já teve por
   * `GET /settings`.
   */
  const integracao = await SmsIntegrationService.mostrar(
    companyId,
    profile === "admin"
  );

  return res.json({
    integracao,
    provedores: SmsIntegrationService.PROVEDORES
  });
};

export const salvarIntegracao = async (
  req: Request,
  res: Response
): Promise<Response> => {
  await exigirAdmin(req);

  const { companyId } = req.user;
  const { provider, apiKey, senderName, active, routeId, routeName } =
    req.body;

  const integracao = await SmsIntegrationService.salvar({
    companyId,
    provider,
    apiKey,
    senderName,
    active,
    routeId,
    routeName
  });

  return res.json(integracao);
};

export const removerIntegracao = async (
  req: Request,
  res: Response
): Promise<Response> => {
  await exigirAdmin(req);

  await SmsIntegrationService.remover(req.user.companyId);

  return res.json({ ok: true });
};

/**
 * Valida a credencial consultando o saldo — não gasta SMS nem manda nada.
 *
 * Aceita uma chave ainda NÃO salva no corpo, para a pessoa conferir antes de
 * gravar. Nesse caso o resultado não carimba erro na integração que está no
 * ar.
 */
export const testarIntegracao = async (
  req: Request,
  res: Response
): Promise<Response> => {
  await exigirAdmin(req);

  const resultado = await SmsIntegrationService.testar(
    req.user.companyId,
    req.body?.apiKey
  );

  return res.json(resultado);
};

export const saldoDoProvedor = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const resultado = await SmsIntegrationService.saldoDoCliente(
    req.user.companyId
  );

  return res.json(resultado);
};

/** As rotas de envio da conta do cliente, com preço — ver o serviço. */
export const rotasDoProvedor = async (
  req: Request,
  res: Response
): Promise<Response> => {
  await exigirAdmin(req);

  return res.json(
    await SmsIntegrationService.rotasDisponiveis(req.user.companyId)
  );
};

/** As entregas informadas pelo provedor — ver o serviço. */
export const entregasDoProvedor = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { dias, limite } = req.query;

  return res.json(
    await SmsIntegrationService.enviadasRecentes({
      companyId: req.user.companyId,
      dias: Number(dias) || 7,
      limite: Number(limite) || 50
    })
  );
};
