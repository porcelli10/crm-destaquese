import axios from "axios";
import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";
const CALENDAR_BASE = "https://www.googleapis.com/calendar/v3";

/**
 * SOMENTE LEITURA, de propósito.
 *
 * `calendar.readonly` é o escopo mais fraco que atende esta tela. Pedir
 * `calendar` (escrita) não custaria nada em código, mas encarece a revisão da
 * tela de consentimento do Google — e um app que pede permissão de escrita sem
 * usar costuma voltar da revisão com pedido de justificativa.
 *
 * `userinfo.email` não é escopo sensível e é o que permite mostrar ao admin
 * QUAL conta está conectada.
 */
const SCOPES = [
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/userinfo.email"
].join(" ");

export interface GoogleTokens {
  refreshToken: string | null;
  accessToken: string;
  expiresAt: Date;
}

export interface GoogleCalendarInfo {
  id: string;
  nome: string;
  principal: boolean;
  papel: string;
}

export interface GoogleAttendee {
  nome: string | null;
  email: string | null;
  resposta: string | null;
}

export interface GoogleEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  htmlLink: string | null;
  descricao: string | null;
  organizador: string | null;
  participantes: GoogleAttendee[];
}

/**
 * A descrição do Google vem em HTML (o editor da agenda é rich text) e sai
 * daqui como TEXTO PURO.
 *
 * Não é preciosismo: injetar esse HTML na tela seria abrir XSS a partir de um
 * convite de agenda — qualquer um que consiga criar evento na agenda do cliente
 * escreveria script na nossa página. Renderizar o HTML cru como texto também não
 * serve: o usuário veria as tags. Então convertemos aqui.
 */
const htmlParaTexto = (html?: string): string | null => {
  if (!html) return null;

  const texto = html
    .replace(/<\s*br\s*\/?\s*>/gi, "\n")
    .replace(/<\s*\/\s*(p|div|li|tr)\s*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#3\d;/g, "'")
    .replace(/&amp;/gi, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return texto || null;
};

export const credenciaisConfiguradas = (): boolean =>
  Boolean(
    process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET &&
      process.env.GOOGLE_REDIRECT_URI
  );

const exigirCredenciais = () => {
  if (!credenciaisConfiguradas()) {
    throw new AppError(
      "Integração com o Google não configurada: defina GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REDIRECT_URI no backend.",
      500
    );
  }
};

/**
 * Traduz o erro do Google para algo acionável.
 *
 * `invalid_grant` é o caso que mais vai aparecer em produção e o mais confuso:
 * significa que a autorização morreu (o usuário revogou o acesso, trocou a
 * senha, ou o app está em modo de teste e passou dos 7 dias). O único caminho é
 * reconectar — dizer isso evita o chamado "parou de funcionar sozinho".
 */
const traduzErro = (err: any): AppError => {
  const dados = err?.response?.data;
  const motivo = dados?.error;
  const detalhe = dados?.error_description || dados?.error?.message;
  const status = err?.response?.status;

  if (motivo === "invalid_grant") {
    return new AppError(
      "A autorização do Google expirou ou foi revogada. Conecte a agenda novamente.",
      400
    );
  }
  if (status === 401) {
    return new AppError(
      "O Google recusou o acesso. Conecte a agenda novamente.",
      400
    );
  }
  if (status === 403 && /accessNotConfigured|has not been used/i.test(String(detalhe))) {
    return new AppError(
      "A Google Calendar API não está habilitada no projeto do Google Cloud.",
      400
    );
  }
  if (status === 403) {
    return new AppError(
      "A conta do Google não tem permissão para ler esta agenda.",
      400
    );
  }
  if (status === 404) {
    return new AppError("Agenda não encontrada na conta conectada.", 400);
  }

  logger.error(
    `Google Calendar: erro não mapeado: ${JSON.stringify(dados || err?.message)}`
  );
  return new AppError(
    "Não foi possível falar com o Google. Tente de novo.",
    400
  );
};

/**
 * URL da tela de consentimento.
 *
 * `access_type=offline` + `prompt=consent` são os dois que garantem o refresh
 * token. Sem `prompt=consent`, a partir da SEGUNDA autorização da mesma conta o
 * Google devolve só o token de acesso — e a conexão morreria em 1h, num erro
 * que só apareceria no dia seguinte.
 *
 * NÃO acrescente `include_granted_scopes=true`. Ele existe para autorização
 * incremental e faz o token HERDAR tudo que aquela conta já concedeu a este
 * mesmo client ID. Estava aqui até 2026-08-03, e como o client é compartilhado
 * com outra integração da casa, o token do CRM chegou ao banco podendo ler e
 * enviar e-mail e mexer no Drive — precisando apenas ler agenda. O estrago de um
 * vazamento passava a ser a conta Google inteira.
 */
export const montarUrlDeConsentimento = (state: string): string => {
  exigirCredenciais();

  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID as string,
    redirect_uri: process.env.GOOGLE_REDIRECT_URI as string,
    response_type: "code",
    scope: SCOPES,
    access_type: "offline",
    prompt: "consent",
    state
  });

  return `${AUTH_URL}?${params.toString()}`;
};

export const trocarCodigoPorTokens = async (
  code: string
): Promise<GoogleTokens> => {
  exigirCredenciais();

  try {
    const { data } = await axios.post(
      TOKEN_URL,
      new URLSearchParams({
        code,
        client_id: process.env.GOOGLE_CLIENT_ID as string,
        client_secret: process.env.GOOGLE_CLIENT_SECRET as string,
        redirect_uri: process.env.GOOGLE_REDIRECT_URI as string,
        grant_type: "authorization_code"
      }),
      { timeout: 30000 }
    );

    if (!data?.access_token) {
      throw new AppError(
        "O Google não devolveu um token. Tente autorizar novamente.",
        400
      );
    }

    return {
      // Pode vir nulo se a conta já tinha autorizado antes. Quem chama decide o
      // que fazer — normalmente reaproveitar o que já está no banco.
      refreshToken: data.refresh_token || null,
      accessToken: data.access_token,
      expiresAt: new Date(Date.now() + Number(data.expires_in || 3600) * 1000)
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw traduzErro(err);
  }
};

export const renovarAccessToken = async (
  refreshToken: string
): Promise<{ accessToken: string; expiresAt: Date }> => {
  exigirCredenciais();

  try {
    const { data } = await axios.post(
      TOKEN_URL,
      new URLSearchParams({
        refresh_token: refreshToken,
        client_id: process.env.GOOGLE_CLIENT_ID as string,
        client_secret: process.env.GOOGLE_CLIENT_SECRET as string,
        grant_type: "refresh_token"
      }),
      { timeout: 30000 }
    );

    return {
      accessToken: data.access_token,
      expiresAt: new Date(Date.now() + Number(data.expires_in || 3600) * 1000)
    };
  } catch (err) {
    throw traduzErro(err);
  }
};

export const buscarEmailDaConta = async (
  accessToken: string
): Promise<string | null> => {
  try {
    const { data } = await axios.get(USERINFO_URL, {
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: 15000
    });
    return data?.email || null;
  } catch (err) {
    // Enfeite: sem o e-mail a conexão funciona igual, só fica sem rótulo.
    logger.warn(`Google Calendar: userinfo falhou (seguindo sem e-mail): ${err}`);
    return null;
  }
};

/**
 * Agendas que a conta enxerga.
 *
 * `primary` (a agenda principal) costuma estar VAZIA em conta usada só para
 * integração — os compromissos moram numa agenda de trabalho ou numa
 * compartilhada por outra pessoa. Sem esta lista, a tela buscaria para sempre na
 * agenda errada e pareceria que a conexão não funciona.
 *
 * `minAccessRole=reader` descarta agendas que a conta enxerga mas não pode ler,
 * que só entrariam na lista para dar erro quando escolhidas.
 */
export const listarAgendas = async (
  accessToken: string
): Promise<GoogleCalendarInfo[]> => {
  try {
    const { data } = await axios.get(`${CALENDAR_BASE}/users/me/calendarList`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      params: { minAccessRole: "reader", maxResults: 250, showHidden: false },
      timeout: 30000
    });

    const agendas: GoogleCalendarInfo[] = (data?.items || []).map((c: any) => ({
      id: String(c.id),
      // `summaryOverride` é o apelido que o dono deu; ganha do nome original,
      // que é como ele reconhece a agenda na interface do Google.
      nome: c.summaryOverride || c.summary || String(c.id),
      principal: Boolean(c.primary),
      papel: c.accessRole || ""
    }));

    // O Google devolve numa ordem própria, que não ajuda quem procura. Na conta
    // desta operação são 80 agendas (uma por cliente): sem ordenar por nome,
    // achar a certa vira rolagem às cegas. A principal fica no topo por ser o
    // padrão de quem acabou de conectar.
    return agendas.sort((a, b) => {
      if (a.principal !== b.principal) return a.principal ? -1 : 1;
      return a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" });
    });
  } catch (err) {
    throw traduzErro(err);
  }
};

/**
 * Eventos da agenda numa janela de tempo.
 *
 * `singleEvents=true` expande as séries recorrentes em ocorrências. Sem isso, um
 * compromisso semanal voltaria como UM evento com regra de recorrência, e a tela
 * mostraria só a primeira ocorrência — parecendo que a agenda está vazia.
 */
export const listarEventos = async (
  accessToken: string,
  calendarId: string,
  timeMin: Date,
  timeMax: Date
): Promise<GoogleEvent[]> => {
  try {
    const { data } = await axios.get(
      `${CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        params: {
          timeMin: timeMin.toISOString(),
          timeMax: timeMax.toISOString(),
          singleEvents: true,
          orderBy: "startTime",
          showDeleted: false,
          maxResults: 250
        },
        timeout: 30000
      }
    );

    return (data?.items || [])
      .filter((e: any) => e.status !== "cancelled")
      .map((e: any) => {
        // Evento de dia inteiro vem em `date` (sem hora); com horário, em
        // `dateTime`. Os dois precisam sair daqui como string ISO.
        const allDay = Boolean(e.start?.date);
        return {
          id: String(e.id),
          title: e.summary || "(sem título)",
          start: e.start?.dateTime || e.start?.date,
          end: e.end?.dateTime || e.end?.date,
          allDay,
          location: e.location || null,
          htmlLink: e.htmlLink || null,
          descricao: htmlParaTexto(e.description),
          organizador: e.organizer?.displayName || e.organizer?.email || null,
          participantes: (e.attendees || []).map((a: any) => ({
            nome: a.displayName || null,
            email: a.email || null,
            resposta: a.responseStatus || null
          }))
        };
      })
      .filter((e: GoogleEvent) => e.start && e.end);
  } catch (err) {
    throw traduzErro(err);
  }
};
