import { sign, verify } from "jsonwebtoken";

import GoogleCredential from "../../models/GoogleCredential";
import AppError from "../../errors/AppError";
import authConfig from "../../config/auth";
import { logger } from "../../utils/logger";
import {
  GoogleCalendarInfo,
  GoogleEvent,
  buscarEmailDaConta,
  credenciaisConfiguradas,
  listarAgendas,
  listarEventos,
  montarUrlDeConsentimento,
  renovarAccessToken,
  trocarCodigoPorTokens
} from "./googleCalendarApi";

/**
 * O refresh token não sai daqui — mesma regra do MetaCredential. O que a tela
 * precisa saber é apenas se está conectado e a qual conta.
 */
const semSegredo = (credential: GoogleCredential | null) => ({
  conectado: Boolean(credential),
  email: credential?.googleEmail || null,
  calendarId: credential?.calendarId || null,
  conectadoEm: credential?.createdAt || null
});

export interface GoogleCalendarStatus {
  conectado: boolean;
  email: string | null;
  calendarId: string | null;
  conectadoEm: Date | null;
  configurado: boolean;
}

const PURPOSE = "google-calendar-oauth";

/**
 * O `state` do OAuth é um JWT curto, não um id solto.
 *
 * A rota de callback é PÚBLICA — o Google redireciona o navegador para lá, sem
 * o cabeçalho de sessão. Se o state fosse só o companyId, qualquer um poderia
 * chamar o callback com o id de outra empresa e plantar a própria agenda nela.
 * Assinado, só vale um state que este backend emitiu, e por 10 minutos.
 */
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
): string => montarUrlDeConsentimento(assinarState(companyId, userId));

/**
 * Fecha o fluxo: troca o código pelos tokens e guarda.
 *
 * Reconectar a MESMA conta pode voltar sem refresh token (o Google só reemite
 * quando quer). Nesse caso aproveitamos o que já está guardado em vez de gravar
 * nulo — gravar nulo mataria uma conexão que estava funcionando.
 */
export const ConectarGoogleCalendarService = async (
  companyId: number,
  code: string
): Promise<GoogleCalendarStatus> => {
  const tokens = await trocarCodigoPorTokens(code);
  const email = await buscarEmailDaConta(tokens.accessToken);

  const existente = await GoogleCredential.findOne({ where: { companyId } });
  const refreshToken = tokens.refreshToken || existente?.refreshToken;

  if (!refreshToken) {
    throw new AppError(
      "O Google não devolveu a autorização de longo prazo. Remova o acesso do CRM na sua Conta Google e conecte de novo.",
      400
    );
  }

  if (existente) {
    await existente.update({
      refreshToken,
      accessToken: tokens.accessToken,
      expiresAt: tokens.expiresAt,
      googleEmail: email || existente.googleEmail
    });
  } else {
    await GoogleCredential.create({
      companyId,
      refreshToken,
      accessToken: tokens.accessToken,
      expiresAt: tokens.expiresAt,
      googleEmail: email,
      calendarId: "primary"
    } as any);
  }

  return StatusGoogleCalendarService(companyId);
};

export const StatusGoogleCalendarService = async (
  companyId: number
): Promise<GoogleCalendarStatus> => {
  const credential = await GoogleCredential.findOne({ where: { companyId } });

  return {
    ...semSegredo(credential),
    // A tela usa isto para explicar "o administrador do sistema ainda não
    // configurou" em vez de mostrar um botão que só daria erro.
    configurado: credenciaisConfiguradas()
  };
};

export const DesconectarGoogleCalendarService = async (
  companyId: number
): Promise<void> => {
  await GoogleCredential.destroy({ where: { companyId } });
};

/**
 * Devolve um token de acesso válido, renovando se preciso.
 *
 * A margem de 60s evita o token que passa na checagem e vence no meio da
 * chamada seguinte.
 */
const tokenValido = async (credential: GoogleCredential): Promise<string> => {
  const margem = 60 * 1000;
  const vencido =
    !credential.accessToken ||
    !credential.expiresAt ||
    new Date(credential.expiresAt).getTime() - margem <= Date.now();

  if (!vencido) return credential.accessToken;

  const { accessToken, expiresAt } = await renovarAccessToken(
    credential.refreshToken
  );

  await credential.update({ accessToken, expiresAt });

  return accessToken;
};

/**
 * Eventos da agenda conectada, na janela que a tela está mostrando.
 *
 * Empresa sem agenda conectada devolve lista vazia, não erro: a tela de
 * Agendamentos tem de funcionar igual para quem nunca conectou nada.
 */
const exigirCredencial = async (
  companyId: number
): Promise<GoogleCredential> => {
  const credential = await GoogleCredential.findOne({ where: { companyId } });

  if (!credential) {
    throw new AppError("Nenhuma agenda do Google conectada.", 400);
  }

  return credential;
};

export const ListarAgendasService = async (
  companyId: number
): Promise<GoogleCalendarInfo[]> => {
  const credential = await exigirCredencial(companyId);
  const accessToken = await tokenValido(credential);

  return listarAgendas(accessToken);
};

/**
 * Troca qual agenda alimenta a tela.
 *
 * Confere contra a lista da conta antes de gravar: um id que a conta não
 * enxerga entraria no banco sem reclamar e a tela passaria a dar 404 do Google a
 * cada carregamento — longe da causa e sem ninguém olhando.
 */
export const EscolherAgendaService = async (
  companyId: number,
  calendarId: string
): Promise<GoogleCalendarStatus> => {
  const credential = await exigirCredencial(companyId);
  const accessToken = await tokenValido(credential);
  const agendas = await listarAgendas(accessToken);

  if (!agendas.some(a => a.id === calendarId)) {
    throw new AppError(
      "Essa agenda não está disponível na conta conectada.",
      400
    );
  }

  await credential.update({ calendarId });

  return StatusGoogleCalendarService(companyId);
};

export const ListarEventosService = async (
  companyId: number,
  start: Date,
  end: Date
): Promise<GoogleEvent[]> => {
  const credential = await GoogleCredential.findOne({ where: { companyId } });

  if (!credential) return [];

  const accessToken = await tokenValido(credential);

  try {
    return await listarEventos(
      accessToken,
      credential.calendarId || "primary",
      start,
      end
    );
  } catch (err) {
    logger.error(
      `Google Calendar: falha ao listar eventos da empresa ${companyId}: ${err}`
    );
    throw err;
  }
};
