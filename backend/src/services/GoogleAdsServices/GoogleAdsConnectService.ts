import axios from "axios";
import { sign, verify } from "jsonwebtoken";

import AppError from "../../errors/AppError";
import authConfig from "../../config/auth";
import GoogleAdsCredential from "../../models/GoogleAdsCredential";
import {
  googleAdsConfigurado,
  obterAccessToken,
  listarContas,
  listarAcoesDeConversao,
  soDigitos,
  explicarFalhaHttp
} from "./googleAdsApi";

/**
 * Conectar a conta do Google Ads da empresa.
 *
 * ## Escopo próprio, e OAuth CLIENT próprio
 *
 * O escopo é `https://www.googleapis.com/auth/adwords`, que dá acesso de
 * ESCRITA à conta de anúncios. Ele não pode conviver com o da Agenda no mesmo
 * consentimento — e o `CLAUDE.md` já registra o estrago de reaproveitar
 * client: o refresh token da Agenda chegou ao banco podendo ler e enviar
 * e-mail porque o client `381609332181` é compartilhado com as automações da
 * casa.
 *
 * Aqui é pior: revogar o acesso do CRM na Conta Google derrubaria a Agenda e
 * as automações junto, e o token teria poder de gravar conversão. Por isso
 * `GOOGLE_ADS_CLIENT_ID`/`SECRET` são variáveis SEPARADAS, com o próprio
 * client. Sem elas o botão aparece desabilitado com o motivo, em vez de
 * conectar errado.
 *
 * **NUNCA use `include_granted_scopes` aqui** — foi ele que fez o token da
 * Agenda herdar Gmail e Drive.
 */

const PURPOSE = "google-ads-oauth";
const ESCOPO = "https://www.googleapis.com/auth/adwords";

const clientId = () =>
  process.env.GOOGLE_ADS_CLIENT_ID || process.env.GOOGLE_CLIENT_ID;
const clientSecret = () =>
  process.env.GOOGLE_ADS_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET;
const redirectUri = () => process.env.GOOGLE_ADS_REDIRECT_URI;

export const configuracao = () => ({
  configurado: Boolean(
    googleAdsConfigurado() && clientId() && clientSecret() && redirectUri()
  ),
  // A tela precisa dizer O QUE falta, não só "não configurado" — quem lê é
  // quem tem acesso ao stack file e resolve em um minuto se souber o nome.
  faltando: [
    !process.env.GOOGLE_ADS_DEVELOPER_TOKEN && "GOOGLE_ADS_DEVELOPER_TOKEN",
    !clientId() && "GOOGLE_ADS_CLIENT_ID",
    !clientSecret() && "GOOGLE_ADS_CLIENT_SECRET",
    !redirectUri() && "GOOGLE_ADS_REDIRECT_URI"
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
    client_id: String(clientId()),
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
      client_id: String(clientId()),
      client_secret: String(clientSecret()),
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
  const cfg = configuracao();

  return {
    ...cfg,
    // O refreshToken NUNCA sai por API, nem para admin. A tela só precisa
    // saber se existe.
    conectado: Boolean(credencial?.refreshToken),
    customerId: credencial?.customerId || null,
    loginCustomerId: credencial?.loginCustomerId || null,
    conversionActionId: credencial?.conversionActionId || null,
    conversionActionName: credencial?.conversionActionName || null,
    currencyCode: credencial?.currencyCode || "BRL",
    active: credencial?.active ?? false,
    lastEventAt: credencial?.lastEventAt || null,
    lastError: credencial?.lastError || null
  };
};

const credencialConectada = async (companyId: number) => {
  const credencial = await GoogleAdsCredential.findOne({ where: { companyId } });
  if (!credencial?.refreshToken) {
    throw new AppError("Conecte a conta do Google Ads primeiro.", 400);
  }
  return credencial;
};

export const ListarContasService = async (
  companyId: number
): Promise<string[]> => {
  const credencial = await credencialConectada(companyId);
  try {
    return await listarContas(await obterAccessToken(credencial.refreshToken));
  } catch (err) {
    throw new AppError(explicarFalhaHttp(err), 400);
  }
};

export const ListarAcoesService = async (companyId: number) => {
  const credencial = await credencialConectada(companyId);
  if (!credencial.customerId) {
    throw new AppError("Escolha a conta de anúncios primeiro.", 400);
  }

  try {
    return await listarAcoesDeConversao(
      await obterAccessToken(credencial.refreshToken),
      credencial.customerId,
      credencial.loginCustomerId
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
  const credencial = await credencialConectada(companyId);

  await credencial.update({
    // `soDigitos` porque o Google mostra "123-456-7890" e a API recusa o
    // hífen. Quem copia do painel cola com hífen, e o erro que isso produz
    // parece "conta não existe".
    customerId: escolha.customerId
      ? soDigitos(escolha.customerId)
      : credencial.customerId,
    loginCustomerId:
      escolha.loginCustomerId !== undefined
        ? soDigitos(escolha.loginCustomerId) || null
        : credencial.loginCustomerId,
    conversionActionId:
      escolha.conversionActionId ?? credencial.conversionActionId,
    conversionActionName:
      escolha.conversionActionName ?? credencial.conversionActionName,
    currencyCode: escolha.currencyCode || credencial.currencyCode || "BRL",
    active: escolha.active ?? credencial.active,
    lastError: null
  } as any);
};

export const DesconectarService = async (companyId: number): Promise<void> => {
  await GoogleAdsCredential.destroy({ where: { companyId } });
};
