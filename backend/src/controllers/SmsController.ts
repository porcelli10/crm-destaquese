import { Request, Response } from "express";

import AppError from "../errors/AppError";
import User from "../models/User";
import SmsOptOut from "../models/SmsOptOut";
import Company from "../models/Company";
import { contarSms } from "../helpers/smsSegments";
import {
  descadastrar,
  recadastrar,
  normalizar
} from "../services/SmsServices/SmsOptOutService";
import {
  obterProvedorDaEmpresa,
  podeEnviarSms
} from "../services/SmsServices/smsProvider";
import SendSmsService from "../services/SmsServices/SendSmsService";
import * as SmsIntegrationService from "../services/SmsServices/SmsIntegrationService";

/**
 * A conta de SMS da empresa, o envio avulso e o descadastro.
 *
 * A conta é sempre do PRÓPRIO cliente (`SmsIntegrations`): ele contrata, ele
 * paga direto ao provedor, e o CRM só envia.
 *
 * Havia aqui uma segunda plateia — a Destaque-se, que creditava segmentos,
 * ligava o SMS por empresa e definia teto diário. Era o interruptor comercial
 * da revenda, e ela saiu em 2026-09-02 junto do saldo, do extrato e do painel
 * de empresas. Ver `SendSmsService` para o porquê.
 *
 * O que sobrou de super admin é o **bloqueio global** de um número, e ele não
 * é comercial: é descadastro, exigência da Anatel e da LGPD.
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

/**
 * Esta empresa consegue mandar SMS, e se não, por quê.
 *
 * Quem decide é o SERVIDOR. Calcular isso na tela faria a regra existir em
 * dois lugares, e no dia em que discordassem o usuário veria o envio travado
 * sem saber por quê — a mesma decisão do `required` dos motivos de
 * finalização, que sai junto da lista.
 *
 * Substituiu o antigo `GET /sms/balance`, que devolvia saldo, teto diário e
 * consumo do dia — os três da revenda, removida em 2026-09-02.
 */
export const situacao = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;

  const envio = await podeEnviarSms(companyId);

  return res.json({
    podeEnviar: envio.podeEnviar,
    providerName: envio.provedor,
    motivoSms: envio.motivo || null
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
  const { companyId } = req.user;

  const contagem = contarSms(text || "");
  const destinatarios = Number(contacts) > 0 ? Number(contacts) : 0;

  /*
   * O TETO DE CARACTERES do provedor desta empresa, junto da contagem.
   *
   * O contador da tela sempre falou de segmentos, que é a unidade de COBRANÇA
   * — e mensagem de dois segmentos é normal. Só que o Dizparos RECUSA acima de
   * 159 caracteres, e isso o contador não tinha como dizer: em 2026-09-25, 14
   * SMS de uma empresa foram recusados entre 15/09 e 25/09, todos com o mesmo
   * texto de 163 caracteres escrito numa automação que ninguém tinha como
   * saber que nasceu quebrada.
   *
   * Vem daqui, e não de uma constante no frontend, porque o teto é do
   * PROVEDOR que a empresa conectou: a Comtele não tem esse limite, e cravar
   * 159 na tela inventaria uma regra para quem não a tem.
   *
   * Nunca derruba a prévia: sem conta conectada — ou com o provedor fora do ar
   * — o contador continua contando segmentos, que é o que ele sempre fez.
   */
  let limiteDoProvedor: number | null = null;
  let nomeDoProvedor: string | null = null;
  try {
    const conta = await obterProvedorDaEmpresa(companyId);
    limiteDoProvedor = conta?.provedor?.limiteDeCaracteres ?? null;
    nomeDoProvedor = conta?.provedor?.nome ?? null;
  } catch (err) {
    limiteDoProvedor = null;
  }

  return res.json({
    ...contagem,
    contacts: destinatarios,
    totalSegments: contagem.segmentos * destinatarios,
    limiteDoProvedor,
    // O nome vai junto porque a frase da tela o cita: "o Dizparos recusa acima
    // de 159" diz o que fazer; "o provedor recusa" manda procurar qual.
    provedor: nomeDoProvedor
  });
};

/**
 * Envio avulso: um número, uma mensagem.
 *
 * Passa pelo MESMO `SendSmsService` da campanha, e é isso que importa aqui:
 * descadastro conferido antes de tudo, e o registro do que saiu. Um caminho de
 * envio "simples" que pulasse essas etapas seria a porta pela qual um número
 * descadastrado volta a receber, sem deixar rastro.
 *
 * Admin apenas: cada clique gasta crédito que a empresa comprou do provedor.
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
  // "sem conta conectada" de "descadastrado" de "o provedor recusou", e um 4xx
  // genérico transformaria os três na mesma mensagem inútil.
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

/*
 * O painel de empresas (saldo, teto diário, interruptor por empresa) saiu em
 * 2026-09-02 com a revenda. O que sobra aqui é o bloqueio global, que não é
 * comercial.
 */

/**
 * Bloqueio global de um número: ele para de receber SMS de QUALQUER empresa
 * do CRM.
 *
 * Sobreviveu à remoção da revenda porque não é controle de custo. Ele nasceu
 * para proteger a reputação da conta master, mas o que ele faz é descadastro —
 * e a Anatel e a LGPD valem igual com a conta sendo do cliente. É a Destaque-se
 * dizendo "este número não recebe mais nada saído daqui", normalmente porque
 * alguém reclamou com ela e não com a loja.
 */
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
