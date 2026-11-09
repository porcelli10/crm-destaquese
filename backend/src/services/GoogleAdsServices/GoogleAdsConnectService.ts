import axios from "axios";
import { sign, verify } from "jsonwebtoken";

import AppError from "../../errors/AppError";
import authConfig from "../../config/auth";
import { logger } from "../../utils/logger";
import GoogleAdsCredential from "../../models/GoogleAdsCredential";
import {
  googleAdsConfigurado,
  clienteOAuthId,
  clienteOAuthSegredo,
  mccDaAgencia,
  obterAccessToken,
  listarContas,
  listarAcoesDeConversao,
  statusDoVinculo,
  nomeDaConta,
  convidarParaOMcc,
  recusadoPeloNivelDeAcesso,
  criarAcaoDeConversao,
  consultarEnvio,
  soDigitos,
  explicarFalhaHttp
} from "./googleAdsApi";
import { acessoDaEmpresa, empresaDaAgencia } from "./acessoGoogleAds";

/**
 * Conectar a conta do Google Ads da empresa.
 *
 * ## Escopo próprio, e OAuth CLIENT próprio
 *
 * Os escopos são `adwords` (ler a conta, criar a ação de conversão) e
 * `datamanager` (enviar a venda — desde 09/11/2026 o envio é pela Data Manager
 * API). Eles não podem conviver com os da Agenda no mesmo consentimento — e o
 * `CLAUDE.md` já registra o estrago de reaproveitar client: o refresh token da
 * Agenda chegou ao banco podendo ler e enviar e-mail porque o client
 * `381609332181` é compartilhado com as automações da casa.
 *
 * Aqui é pior: revogar o acesso do CRM na Conta Google derrubaria a Agenda e
 * as automações junto, e o token teria poder de gravar conversão. Por isso
 * `GOOGLE_ADS_CLIENT_ID`/`SECRET` são variáveis SEPARADAS, com o próprio
 * client. Sem elas o botão aparece desabilitado com o motivo, em vez de
 * conectar errado.
 *
 * **NUNCA use `include_granted_scopes` aqui** — foi ele que fez o token da
 * Agenda herdar Gmail e Drive.
 *
 * ## Login da agência
 *
 * A empresa da agência (`GOOGLE_ADS_AGENCIA_EMPRESA_ID`) conecta UMA vez; as
 * outras empresas só escolhem a conta e a ação, e o CRM fala com elas pelo MCC
 * da agência (`acessoDaEmpresa`). Conectar uma Conta Google própria continua
 * possível e tem prioridade.
 */

const PURPOSE = "google-ads-oauth";
const ESCOPO = [
  "https://www.googleapis.com/auth/adwords",
  "https://www.googleapis.com/auth/datamanager"
].join(" ");

const redirectUri = () => process.env.GOOGLE_ADS_REDIRECT_URI;

/** "7665947037" → "766-594-7037", como o painel do Google mostra. */
export const formatarIdDaConta = (id?: string | null): string => {
  const d = soDigitos(id);
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d;
};

export const configuracao = () => ({
  configurado: Boolean(googleAdsConfigurado() && redirectUri()),
  // A tela precisa dizer O QUE falta, não só "não configurado" — quem lê é
  // quem tem acesso ao stack file e resolve em um minuto se souber o nome.
  faltando: [
    !clienteOAuthId() && "GOOGLE_ADS_CLIENT_ID",
    !clienteOAuthSegredo() && "GOOGLE_ADS_CLIENT_SECRET",
    !redirectUri() && "GOOGLE_ADS_REDIRECT_URI",
    !mccDaAgencia() && "GOOGLE_ADS_MCC_ID"
  ].filter(Boolean)
});

export const assinarState = (companyId: number, userId: number): string =>
  sign({ companyId, userId, purpose: PURPOSE }, authConfig.secret, {
    expiresIn: "10m"
  });

export const lerState = (state: string): { companyId: number } => {
  try {
    const payload = verify(state, authConfig.secret) as any;
    if (payload?.purpose !== PURPOSE || !payload?.companyId) {
      throw new Error("state fora de propósito");
    }
    return { companyId: Number(payload.companyId) };
  } catch (err) {
    throw new AppError(
      "A autorização expirou ou é inválida. Tente conectar novamente.",
      400
    );
  }
};

export const UrlDeAutorizacaoService = (
  companyId: number,
  userId: number
): string => {
  const { configurado, faltando } = configuracao();
  if (!configurado) {
    throw new AppError(
      `Google Ads não configurado no servidor (falta ${faltando.join(", ")}).`,
      400
    );
  }

  const p = new URLSearchParams({
    client_id: String(clienteOAuthId()),
    redirect_uri: String(redirectUri()),
    response_type: "code",
    scope: ESCOPO,
    // Os dois são obrigatórios. Sem `prompt=consent`, a partir da SEGUNDA
    // autorização da mesma conta o Google devolve só o token de acesso e a
    // conexão morre em 1h — num erro que só aparece no dia seguinte. É a mesma
    // armadilha já documentada na Agenda.
    access_type: "offline",
    prompt: "consent",
    state: assinarState(companyId, userId)
  });

  return `https://accounts.google.com/o/oauth2/v2/auth?${p.toString()}`;
};

export const ConectarService = async (
  companyId: number,
  code: string
): Promise<void> => {
  const { data } = await axios.post(
    "https://oauth2.googleapis.com/token",
    new URLSearchParams({
      code,
      client_id: String(clienteOAuthId()),
      client_secret: String(clienteOAuthSegredo()),
      redirect_uri: String(redirectUri()),
      grant_type: "authorization_code"
    }).toString(),
    { headers: { "Content-Type": "application/x-www-form-urlencoded" } }
  );

  const existente = await GoogleAdsCredential.findOne({ where: { companyId } });

  // Reconectar a MESMA conta pode voltar sem refresh token. Aproveitamos o que
  // já está guardado em vez de gravar nulo — gravar nulo mataria uma conexão
  // que estava funcionando.
  const refreshToken = data?.refresh_token || existente?.refreshToken;

  if (!refreshToken) {
    throw new AppError(
      "O Google não devolveu a autorização de longo prazo. Remova o acesso do CRM na sua Conta Google e conecte de novo.",
      400
    );
  }

  if (existente) {
    await existente.update({ refreshToken, active: true, lastError: null });
  } else {
    await GoogleAdsCredential.create({
      companyId,
      refreshToken,
      active: true
    } as any);
  }
};

export const StatusService = async (companyId: number) => {
  const credencial = await GoogleAdsCredential.findOne({ where: { companyId } });
  const acesso = await acessoDaEmpresa(companyId, credencial);
  const cfg = configuracao();

  return {
    ...cfg,
    // O refreshToken NUNCA sai por API, nem para admin. A tela só precisa
    // saber se existe e de quem é.
    conectado: Boolean(acesso),
    conectadoProprio: Boolean(credencial?.refreshToken),
    usaLoginDaAgencia: Boolean(acesso?.daAgencia),
    ehEmpresaDaAgencia: companyId === empresaDaAgencia(),
    mcc: formatarIdDaConta(mccDaAgencia()) || null,
    customerId: credencial?.customerId || null,
    loginCustomerId: credencial?.loginCustomerId || null,
    conversionActionId: credencial?.conversionActionId || null,
    conversionActionName: credencial?.conversionActionName || null,
    currencyCode: credencial?.currencyCode || "BRL",
    active: credencial?.active ?? false,
    lastEventAt: credencial?.lastEventAt || null,
    lastError: credencial?.lastError || null,
    lastRequestStatus: credencial?.lastRequestStatus || null
  };
};

/** Login que vale para a empresa; erro claro se não houver nenhum. */
const acessoObrigatorio = async (companyId: number) => {
  const credencial = await GoogleAdsCredential.findOne({ where: { companyId } });
  const acesso = await acessoDaEmpresa(companyId, credencial);
  if (!acesso) {
    throw new AppError(
      "Google Ads não conectado: conecte uma Conta Google aqui ou peça à agência para conectar a dela.",
      400
    );
  }
  return { credencial, acesso };
};

export const ListarContasService = async (
  companyId: number
): Promise<string[]> => {
  const { credencial } = await acessoObrigatorio(companyId);
  // Com o login da AGÊNCIA não se lista: a lista seria a de todos os clientes
  // do MCC, e a tela de uma loja não pode mostrar as contas das outras. Aí o
  // admin digita o id da conta.
  if (!credencial?.refreshToken) return [];
  try {
    return await listarContas(await obterAccessToken(credencial.refreshToken));
  } catch (err) {
    throw new AppError(explicarFalhaHttp(err), 400);
  }
};

export const ListarAcoesService = async (companyId: number) => {
  const { credencial, acesso } = await acessoObrigatorio(companyId);
  if (!credencial?.customerId) {
    throw new AppError("Escolha a conta de anúncios primeiro.", 400);
  }

  try {
    return await listarAcoesDeConversao(
      await obterAccessToken(acesso.refreshToken),
      credencial.customerId,
      acesso.loginCustomerId
    );
  } catch (err) {
    throw new AppError(explicarFalhaHttp(err), 400);
  }
};

interface Escolha {
  customerId?: string;
  loginCustomerId?: string;
  conversionActionId?: string;
  conversionActionName?: string;
  currencyCode?: string;
  active?: boolean;
}

export const EscolherService = async (
  companyId: number,
  escolha: Escolha
): Promise<void> => {
  const { credencial } = await acessoObrigatorio(companyId);

  // Com o login da agência a empresa ainda pode não ter linha: ela nasce aqui,
  // sem refresh token (o token é o da agência).
  const linha =
    credencial ||
    (await GoogleAdsCredential.create({ companyId, active: true } as any));

  const trocouConta =
    escolha.customerId !== undefined &&
    soDigitos(escolha.customerId) !== soDigitos(linha.customerId);

  await linha.update({
    // `soDigitos` porque o Google mostra "123-456-7890" e a API recusa o
    // hífen. Quem copia do painel cola com hífen, e o erro que isso produz
    // parece "conta não existe".
    customerId:
      escolha.customerId !== undefined
        ? soDigitos(escolha.customerId) || null
        : linha.customerId,
    loginCustomerId:
      escolha.loginCustomerId !== undefined
        ? soDigitos(escolha.loginCustomerId) || null
        : linha.loginCustomerId,
    // Trocou de conta: a ação de conversão da conta anterior não existe na
    // nova, e mandar a venda para ela seria recusa na certa.
    conversionActionId: trocouConta
      ? null
      : escolha.conversionActionId ?? linha.conversionActionId,
    conversionActionName: trocouConta
      ? null
      : escolha.conversionActionName ?? linha.conversionActionName,
    currencyCode: escolha.currencyCode || linha.currencyCode || "BRL",
    active: escolha.active ?? linha.active,
    lastError: null
  } as any);

  if (trocouConta) {
    logger.info(
      `[google-ads] empresa ${companyId} apontou a conversão para a conta ${soDigitos(escolha.customerId)}`
    );
  }
};

/**
 * A conta escolhida está vinculada ao MCC da agência? E qual o nome dela?
 *
 * O nome é a conferência de que o id digitado é o da loja certa — com o login
 * da agência, um dígito trocado mandaria as vendas para a conta de outro
 * cliente.
 */
export const VinculoService = async (companyId: number) => {
  const { credencial, acesso } = await acessoObrigatorio(companyId);
  const mcc = mccDaAgencia();
  if (!credencial?.customerId) {
    return { customerId: null, status: null, nome: null, mcc: formatarIdDaConta(mcc) };
  }
  if (!mcc) throw new AppError("Falta GOOGLE_ADS_MCC_ID no servidor.", 400);

  try {
    const token = await obterAccessToken(acesso.refreshToken);
    const status = await statusDoVinculo(token, mcc, credencial.customerId);
    // Só dá para ler o nome com o vínculo ativo (ou com login próprio).
    const nome =
      status === "ACTIVE" || !acesso.daAgencia
        ? await nomeDaConta(token, acesso.loginCustomerId, credencial.customerId).catch(() => null)
        : null;
    return {
      customerId: formatarIdDaConta(credencial.customerId),
      status,
      nome,
      mcc: formatarIdDaConta(mcc)
    };
  } catch (err) {
    throw new AppError(explicarFalhaHttp(err), 400);
  }
};

/**
 * Convida a conta para o MCC da agência.
 *
 * O Google só permite isso com o projeto no nível Básico; no Exploração a
 * chamada é recusada e a resposta traz o PASSO A PASSO para o cliente pedir o
 * vínculo pelo lado dele. Quando o Básico for aprovado, o mesmo botão passa a
 * mandar o convite de verdade, sem mudar código.
 */
export const ConviteService = async (companyId: number) => {
  const { credencial, acesso } = await acessoObrigatorio(companyId);
  const mcc = mccDaAgencia();
  if (!credencial?.customerId) {
    throw new AppError("Informe o id da conta de anúncios primeiro.", 400);
  }
  if (!mcc) throw new AppError("Falta GOOGLE_ADS_MCC_ID no servidor.", 400);

  const guia = {
    mcc: formatarIdDaConta(mcc),
    passos: [
      "Entre no Google Ads da loja (ads.google.com) com a conta dona dos anúncios.",
      "Clique em Administrador (ícone de engrenagem) → Acesso e segurança → aba Administradores.",
      "Clique no + e informe o ID da agência: " + formatarIdDaConta(mcc) + ".",
      "Confirme em Enviar solicitação. A agência aceita do lado dela e o CRM mostra o vínculo como ativo."
    ]
  };

  try {
    const token = await obterAccessToken(acesso.refreshToken);
    const status = await statusDoVinculo(token, mcc, credencial.customerId);
    if (status === "ACTIVE") return { enviado: false, jaVinculado: true, guia: null };
    if (status === "PENDING") return { enviado: false, pendente: true, guia };

    await convidarParaOMcc(token, mcc, credencial.customerId);
    logger.info(`[google-ads] convite do MCC ${mcc} enviado à conta ${credencial.customerId} (empresa ${companyId})`);
    return { enviado: true, guia: null };
  } catch (err) {
    if (recusadoPeloNivelDeAcesso(err)) {
      return { enviado: false, precisaDoCliente: true, guia };
    }
    throw new AppError(explicarFalhaHttp(err), 400);
  }
};

/** Cria a ação "Venda no CRM" na conta escolhida e já a deixa selecionada. */
export const CriarAcaoService = async (companyId: number) => {
  const { credencial, acesso } = await acessoObrigatorio(companyId);
  if (!credencial?.customerId) {
    throw new AppError("Escolha a conta de anúncios primeiro.", 400);
  }
  try {
    const token = await obterAccessToken(acesso.refreshToken);
    const acao = await criarAcaoDeConversao(
      token,
      credencial.customerId,
      acesso.loginCustomerId,
      credencial.currencyCode || "BRL"
    );
    await credencial.update({
      conversionActionId: acao.id,
      conversionActionName: acao.name,
      lastError: null
    } as any);
    logger.info(`[google-ads] ação "${acao.name}" (${acao.id}) criada na conta ${credencial.customerId} (empresa ${companyId})`);
    return acao;
  } catch (err) {
    throw new AppError(explicarFalhaHttp(err), 400);
  }
};

/**
 * O Google aceitou o último envio? A Data Manager processa depois (~30 min);
 * aqui se pergunta e se guarda a resposta para a tela.
 */
export const ConferirEnvioService = async (companyId: number) => {
  const { credencial, acesso } = await acessoObrigatorio(companyId);
  if (!credencial?.lastRequestId) {
    throw new AppError("Nenhuma venda foi enviada ainda.", 400);
  }
  try {
    const token = await obterAccessToken(acesso.refreshToken);
    const { status, erros } = await consultarEnvio(token, credencial.lastRequestId);
    const texto = erros.length ? `${status}: ${erros.join("; ")}` : status;
    await credencial.update({ lastRequestStatus: texto } as any);
    return { status, erros };
  } catch (err) {
    throw new AppError(explicarFalhaHttp(err), 400);
  }
};

export const DesconectarService = async (companyId: number): Promise<void> => {
  await GoogleAdsCredential.destroy({ where: { companyId } });
};
