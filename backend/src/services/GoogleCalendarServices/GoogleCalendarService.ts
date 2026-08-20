import { sign, verify } from "jsonwebtoken";

import GoogleCredential from "../../models/GoogleCredential";
import AppError from "../../errors/AppError";
import authConfig from "../../config/auth";
import { logger } from "../../utils/logger";
import {
  GoogleCalendarInfo,
  GoogleEvent,
  apagarEvento,
  atualizarEvento,
  buscarEmailDaConta,
  credenciaisConfiguradas,
  criarEvento,
  listarAgendas,
  listarEventos,
  montarUrlDeConsentimento,
  renovarAccessToken,
  trocarCodigoPorTokens
} from "./googleCalendarApi";
import {
  DadosDoCompromisso,
  montarEventoDoGoogle,
  temEscopoDeEscrita
} from "../../helpers/compromissoDoGoogle";

/**
 * O refresh token não sai daqui — mesma regra do MetaCredential. O que a tela
 * precisa saber é apenas se está conectado e a qual conta.
 */
const semSegredo = (credential: GoogleCredential | null) => ({
  conectado: Boolean(credential),
  email: credential?.googleEmail || null,
  calendarId: credential?.calendarId || null,
  conectadoEm: credential?.createdAt || null,
  /*
   * O que a tela usa para mostrar "Novo compromisso" ou, no lugar dele, o aviso
   * de que é preciso reconectar.
   *
   * Sem isto o botão apareceria para as 6 empresas que conectaram antes de
   * 2026-08-20 e falharia com 403 no clique — a mesma armadilha que a coluna
   * "Conversões" da tela de Anúncios já resolve para a Meta. Os escopos não
   * saem por API: a tela recebe só o booleano.
   */
  podeMarcarCompromisso: Boolean(
    credential && temEscopoDeEscrita(credential.scopes)
  ),
  fusoDaAgenda: credential?.calendarTimeZone || null
});

export interface GoogleCalendarStatus {
  conectado: boolean;
  email: string | null;
  calendarId: string | null;
  conectadoEm: Date | null;
  configurado: boolean;
  podeMarcarCompromisso: boolean;
  fusoDaAgenda: string | null;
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
      googleEmail: email || existente.googleEmail,
      // Sempre o valor NOVO, mesmo que venha nulo: reconectar é justamente o
      // caminho por onde os escopos mudam, e manter o antigo faria uma conexão
      // que perdeu a permissão continuar se declarando capaz de escrever.
      scopes: tokens.scopes
    });
  } else {
    await GoogleCredential.create({
      companyId,
      refreshToken,
      accessToken: tokens.accessToken,
      expiresAt: tokens.expiresAt,
      googleEmail: email,
      calendarId: "primary",
      scopes: tokens.scopes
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

  const { accessToken, expiresAt, scopes } = await renovarAccessToken(
    credential.refreshToken
  );

  // A renovação também traz o `scope`. É por aqui que as conexões gravadas
  // antes desta coluna existir se declaram sozinhas — sem backfill, sem
  // palpite: na primeira renovação elas passam a dizer que são de leitura.
  await credential.update({
    accessToken,
    expiresAt,
    ...(scopes ? { scopes } : {})
  });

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
  const escolhida = agendas.find(a => a.id === calendarId);

  if (!escolhida) {
    throw new AppError(
      "Essa agenda não está disponível na conta conectada.",
      400
    );
  }

  /*
   * O fuso é gravado JUNTO da agenda, no mesmo ato.
   *
   * Ele é propriedade da agenda, não da conta: trocar de agenda pode trocar o
   * fuso (nesta conta há clientes em São Paulo, Cuiabá, Campo Grande e Boa
   * Vista). Guardar num segundo momento deixaria uma janela em que a agenda já
   * é a nova e o fuso ainda é o antigo — e o compromisso cairia uma hora fora
   * sem nada acusar.
   */
  await credential.update({
    calendarId,
    calendarTimeZone: escolhida.fusoHorario
  });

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

/* -------------------------------------------------------------------------
 * Marcar compromisso pelo painel
 *
 * O agente de IA já escreve nessas agendas desde julho ("Agendado pelo
 * agente..."). O que não existia era o caminho do PAINEL para a agenda: quem
 * atende no CRM não tinha como marcar nada, só o robô tinha.
 * ---------------------------------------------------------------------- */

/**
 * A permissão é conferida ANTES de qualquer chamada ao Google.
 *
 * Deixar o 403 acontecer também funcionaria, mas gastaria uma ida à rede para
 * descobrir o que já está gravado no banco — e, pior, a frase que volta de lá
 * depende de a Meta... do Google manter o mesmo `reason`. Aqui a explicação é
 * nossa e é sempre a mesma.
 */
const exigirPermissaoDeEscrita = (credential: GoogleCredential): void => {
  if (!temEscopoDeEscrita(credential.scopes)) {
    throw new AppError(
      "A agenda foi conectada apenas para leitura. Reconecte a agenda do Google para poder marcar compromissos.",
      400
    );
  }
};

/**
 * O fuso da agenda, com uma volta ao Google só quando ele ainda não está
 * guardado.
 *
 * Guardado é o caso normal: `EscolherAgendaService` grava no ato. O caminho de
 * baixo cobre as conexões anteriores a 2026-08-20, cuja coluna nasce nula e que
 * ninguém obrigou a reescolher a agenda. Sem ele, essas empresas veriam um erro
 * pedindo para "escolher a agenda de novo" sem nenhum motivo aparente.
 *
 * O valor descoberto é gravado — a segunda marcação já não paga essa chamada.
 */
const fusoDaAgenda = async (
  credential: GoogleCredential,
  accessToken: string
): Promise<string> => {
  if (credential.calendarTimeZone) return credential.calendarTimeZone;

  const calendarId = credential.calendarId || "primary";
  const agendas = await listarAgendas(accessToken);
  const atual = agendas.find(a => a.id === calendarId);

  if (!atual?.fusoHorario) {
    throw new AppError(
      "Não foi possível descobrir o fuso horário da agenda. Escolha a agenda novamente em Agendamentos.",
      400
    );
  }

  if (!atual.podeEscrever) {
    throw new AppError(
      "A conta do Google só consegue LER esta agenda. Escolha uma agenda em que ela possa escrever.",
      400
    );
  }

  await credential.update({ calendarTimeZone: atual.fusoHorario });

  return atual.fusoHorario;
};

export interface DadosDeCompromissoRecebidos {
  titulo: string;
  inicio: string;
  fim: string;
  local?: string | null;
  descricao?: string | null;
}

const prepararEscrita = async (
  companyId: number,
  dados: DadosDeCompromissoRecebidos,
  autor: string | null
): Promise<{
  credential: GoogleCredential;
  accessToken: string;
  calendarId: string;
  evento: ReturnType<typeof montarEventoDoGoogle>;
}> => {
  const credential = await exigirCredencial(companyId);
  exigirPermissaoDeEscrita(credential);

  const accessToken = await tokenValido(credential);
  const fusoHorario = await fusoDaAgenda(credential, accessToken);

  const evento = montarEventoDoGoogle({
    ...dados,
    autor,
    fusoHorario
  } as DadosDoCompromisso);

  return {
    credential,
    accessToken,
    calendarId: credential.calendarId || "primary",
    evento
  };
};

export const CriarCompromissoService = async (
  companyId: number,
  dados: DadosDeCompromissoRecebidos,
  autor: string | null
): Promise<GoogleEvent> => {
  const { accessToken, calendarId, evento } = await prepararEscrita(
    companyId,
    dados,
    autor
  );

  const criado = await criarEvento(accessToken, calendarId, evento);

  logger.info(
    `Google Calendar: compromisso ${criado.id} criado na empresa ${companyId} por ${
      autor || "usuário sem nome"
    }`
  );

  return criado;
};

export const AtualizarCompromissoService = async (
  companyId: number,
  eventId: string,
  dados: DadosDeCompromissoRecebidos,
  autor: string | null
): Promise<GoogleEvent> => {
  const { accessToken, calendarId, evento } = await prepararEscrita(
    companyId,
    dados,
    autor
  );

  return atualizarEvento(accessToken, calendarId, eventId, evento);
};

export const ApagarCompromissoService = async (
  companyId: number,
  eventId: string
): Promise<void> => {
  const credential = await exigirCredencial(companyId);
  exigirPermissaoDeEscrita(credential);

  const accessToken = await tokenValido(credential);

  await apagarEvento(
    accessToken,
    credential.calendarId || "primary",
    eventId
  );

  logger.info(
    `Google Calendar: compromisso ${eventId} apagado na empresa ${companyId}`
  );
};
