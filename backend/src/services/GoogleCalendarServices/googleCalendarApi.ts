import axios from "axios";
import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";
import {
  EventoDeDiaInteiro,
  EventoDoGoogle,
  papelPermiteEscrever
} from "../../helpers/compromissoDoGoogle";

/**
 * O corpo que criar/editar aceita: o compromisso com horário (painel) ou o de
 * DIA INTEIRO (`start.date`/`end.date`, fim exclusivo) que a previsão de
 * entrega da O.S. usa.
 */
type CorpoDoEvento = EventoDoGoogle | EventoDeDiaInteiro;

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo";
const CALENDAR_BASE = "https://www.googleapis.com/calendar/v3";

/**
 * Os três escopos, e por que não são outros.
 *
 * Até 2026-08-20 isto era só `calendar.readonly`: a tela lia a agenda e nada
 * mais. Marcar compromisso pelo painel exige escrita — e a escolha aqui é o
 * conjunto MÍNIMO que faz as duas coisas, não o `calendar` cheio.
 *
 * - `calendar.events` — ver e editar eventos. É o que substitui o
 *   `calendar.readonly`: ele já cobre a leitura dos eventos que a tela faz.
 *   O `calendar` completo daria de quebra ACL, configurações e criação de
 *   agendas, que o CRM nunca precisou, e o que sobra de permissão é o que
 *   aparece na tela de consentimento do cliente.
 * - `calendar.calendarlist.readonly` — só a LISTA de agendas, para o seletor.
 *   O `calendar.events` sozinho não enxerga `calendarList`, e sem ela o admin
 *   não teria como escolher entre as 87 agendas da conta.
 * - `userinfo.email` — não é sensível, e é o que mostra QUAL conta conectou.
 *
 * ATENÇÃO: token já emitido não ganha escopo novo. Quem conectou antes desta
 * mudança continua só com leitura e precisa reconectar — é por isso que os
 * escopos concedidos são guardados no banco e conferidos antes de tentar
 * escrever.
 */
const SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/userinfo.email"
].join(" ");

export interface GoogleTokens {
  refreshToken: string | null;
  accessToken: string;
  expiresAt: Date;
  // O que a conta REALMENTE concedeu, como o Google devolveu. Guardado para a
  // tela poder dizer "reconecte para marcar compromissos" em vez de deixar o
  // atendente descobrir por um 403 no clique — mesma regra do MetaCredential.
  scopes: string | null;
}

export interface GoogleCalendarInfo {
  id: string;
  nome: string;
  principal: boolean;
  papel: string;
  // Dá para MARCAR compromisso nesta agenda? A lista traz também as que a conta
  // só consegue ler, e escolher uma delas é legítimo para leitura.
  podeEscrever: boolean;
  // O fuso é da AGENDA, e nesta conta ele varia (America/Sao_Paulo,
  // America/Cuiaba, America/Campo_Grande, America/Boa_Vista). É ele que decide
  // a que horas o compromisso cai.
  fusoHorario: string | null;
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
  // Ocorrência de uma série (`singleEvents=true` expande as recorrências). A
  // tela precisa saber para avisar que a edição vale só para aquele dia — quem
  // acha que está mexendo na série inteira mexeria e não veria efeito nenhum
  // nas outras.
  recorrente: boolean;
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
// As duas frases do "esse evento não existe mais" (404 e 410). Exportadas para
// quem precisa distinguir "sumiu da agenda" (recriar) de "falhou" (tentar depois).
const MSG_NAO_ENCONTRADO = "Agenda ou compromisso não encontrado na conta conectada.";
const MSG_JA_NAO_EXISTE = "Esse compromisso já não existe na agenda.";

export const eventoSumiuDaAgenda = (err: any): boolean =>
  err instanceof AppError &&
  (err.message === MSG_NAO_ENCONTRADO || err.message === MSG_JA_NAO_EXISTE);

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

  /*
   * Escopo insuficiente é o 403 que TODAS as conexões anteriores a 2026-08-20
   * vão dar ao tentar marcar compromisso: elas foram autorizadas só para
   * leitura, e token já emitido não ganha escopo novo.
   *
   * Ele precisa de frase própria porque a ação é outra: aqui não adianta mexer
   * em permissão de agenda nem no Google Cloud — é reconectar, e ponto. A
   * checagem normal acontece antes, olhando os escopos guardados; isto é a rede
   * de baixo, para o caso de o usuário ter revogado só uma permissão.
   */
  const motivoDetalhado = String(
    dados?.error?.errors?.[0]?.reason || motivo || ""
  );
  if (
    status === 403 &&
    /insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(
      `${motivoDetalhado} ${detalhe}`
    )
  ) {
    return new AppError(
      "A agenda foi conectada apenas para leitura. Reconecte a agenda do Google para poder marcar compromissos.",
      400
    );
  }

  if (status === 403) {
    return new AppError(
      "A conta do Google não tem permissão para alterar esta agenda.",
      400
    );
  }
  if (status === 404) {
    return new AppError(MSG_NAO_ENCONTRADO, 400);
  }
  // O Google responde 410 para evento que já foi apagado. Tratar como erro
  // genérico faria o painel dizer "tente de novo" para uma tentativa que nunca
  // vai dar certo.
  if (status === 410) {
    return new AppError(MSG_JA_NAO_EXISTE, 400);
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
      expiresAt: new Date(Date.now() + Number(data.expires_in || 3600) * 1000),
      // O usuário pode DESMARCAR permissões na tela de consentimento: o que
      // pedimos e o que foi concedido não são a mesma coisa, e é o concedido
      // que manda.
      scopes: data.scope || null
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw traduzErro(err);
  }
};

export const renovarAccessToken = async (
  refreshToken: string
): Promise<{ accessToken: string; expiresAt: Date; scopes: string | null }> => {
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
      expiresAt: new Date(Date.now() + Number(data.expires_in || 3600) * 1000),
      // A renovação também devolve o `scope`, e é o que faz as conexões
      // anteriores a 2026-08-20 (gravadas sem esta coluna) se declararem
      // sozinhas como somente-leitura na primeira renovação.
      scopes: data.scope || null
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
      papel: c.accessRole || "",
      podeEscrever: papelPermiteEscrever(c.accessRole),
      fusoHorario: c.timeZone || null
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
 * Um evento do Google no formato que a tela usa.
 *
 * Implementação única de propósito: a listagem e as respostas de criar/editar
 * passam pelo mesmo tradutor. Com duas, o compromisso recém-criado voltaria com
 * uma forma um pouco diferente da que a tela já desenha — e a divergência
 * apareceria como "só aparece direito depois de recarregar".
 */
const paraGoogleEvent = (e: any): GoogleEvent => {
  // Evento de dia inteiro vem em `date` (sem hora); com horário, em `dateTime`.
  // Os dois precisam sair daqui como string ISO.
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
    })),
    recorrente: Boolean(e.recurringEventId)
  };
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
      .map(paraGoogleEvent)
      .filter((e: GoogleEvent) => e.start && e.end);
  } catch (err) {
    throw traduzErro(err);
  }
};

/**
 * Cria o compromisso e devolve o evento já no formato da tela.
 *
 * `sendUpdates=none`: o compromisso é do cliente da loja, não um convite. Sem
 * isto, o Google mandaria e-mail em nome da conta conectada para qualquer
 * participante herdado — e ninguém no fluxo do painel pediu para convidar
 * ninguém.
 */
export const criarEvento = async (
  accessToken: string,
  calendarId: string,
  evento: CorpoDoEvento
): Promise<GoogleEvent> => {
  try {
    const { data } = await axios.post(
      `${CALENDAR_BASE}/calendars/${encodeURIComponent(calendarId)}/events`,
      evento,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        params: { sendUpdates: "none" },
        timeout: 30000
      }
    );

    return paraGoogleEvent(data);
  } catch (err) {
    throw traduzErro(err);
  }
};

/**
 * PATCH, e não PUT.
 *
 * O `PUT` do Google substitui o evento inteiro: campos que não mandamos —
 * participantes, lembretes, anexos, a recorrência — seriam APAGADOS. Numa
 * agenda em que o agente de IA também escreve, corrigir o horário de um
 * compromisso destruiria o resto dele sem dizer nada.
 */
export const atualizarEvento = async (
  accessToken: string,
  calendarId: string,
  eventId: string,
  evento: CorpoDoEvento
): Promise<GoogleEvent> => {
  try {
    const { data } = await axios.patch(
      `${CALENDAR_BASE}/calendars/${encodeURIComponent(
        calendarId
      )}/events/${encodeURIComponent(eventId)}`,
      evento,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        params: { sendUpdates: "none" },
        timeout: 30000
      }
    );

    return paraGoogleEvent(data);
  } catch (err) {
    throw traduzErro(err);
  }
};

export const apagarEvento = async (
  accessToken: string,
  calendarId: string,
  eventId: string
): Promise<void> => {
  try {
    await axios.delete(
      `${CALENDAR_BASE}/calendars/${encodeURIComponent(
        calendarId
      )}/events/${encodeURIComponent(eventId)}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        params: { sendUpdates: "none" },
        timeout: 30000
      }
    );
  } catch (err) {
    // Apagar o que já não existe é o resultado que se queria. O Google responde
    // 410 (e às vezes 404) nesse caso, e transformar isso em erro faria o
    // painel acusar falha numa remoção que aconteceu.
    const status = (err as any)?.response?.status;
    if (status === 410 || status === 404) return;
    throw traduzErro(err);
  }
};
