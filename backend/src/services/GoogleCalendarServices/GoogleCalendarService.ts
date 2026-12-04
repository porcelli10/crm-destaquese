import { sign, verify } from "jsonwebtoken";

import GoogleCredential from "../../models/GoogleCredential";
import Company from "../../models/Company";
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
  trocarCodigoPorTokens
} from "./googleCalendarApi";
import { tokenValido } from "./tokenDoGoogle";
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
  fusoDaAgenda: credential?.calendarTimeZone || null,
  // O nome da agenda vem do banco, gravado no ato da escolha — a aba
  // Agendamentos o mostra sem listar as 80 agendas da conta.
  calendarNome: credential?.calendarName || null
});

export interface GoogleCalendarStatus {
  conectado: boolean;
  email: string | null;
  calendarId: string | null;
  conectadoEm: Date | null;
  configurado: boolean;
  podeMarcarCompromisso: boolean;
  fusoDaAgenda: string | null;
  calendarNome: string | null;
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

// `tokenValido` mora em `tokenDoGoogle.ts` (módulo sem `config/auth`).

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
    calendarTimeZone: escolhida.fusoHorario,
    // O nome é copiado aqui, não lido por join: é o que a aba Agendamentos
    // mostra sem reabrir a lista das 80 agendas.
    calendarName: escolhida.nome
  });

  return StatusGoogleCalendarService(companyId);
};

/**
 * Para a tela central da Empresa 1: as empresas que já conectaram a agenda do
 * Google, com a agenda que cada uma usa hoje. É daqui que o super-admin atribui
 * a agenda de cada empresa — sem precisar entrar em cada uma.
 *
 * Não lista as 80 agendas da conta: isso é por empresa e sai caro (uma ida ao
 * Google por empresa). A tela pede as agendas de UMA empresa só quando o
 * super-admin vai de fato trocá-la.
 */
export interface EmpresaComAgenda {
  companyId: number;
  companyName: string;
  conectada: boolean;
  email: string | null;
  calendarId: string | null;
  calendarNome: string | null;
  podeMarcarCompromisso: boolean;
}

/**
 * TODAS as empresas ativas, conectadas ou não (2026-12-04). Só as conectadas
 * deixavam de fora 53 das 85: a conta Google é a mesma para quase todas, e o
 * super-admin precisa poder dar agenda a quem nunca conectou nada — a conexão
 * é criada na escolha (`AdminEscolherAgendaService`). Empresa pausada só
 * aparece se já tiver conexão.
 */
export const ListarEmpresasComAgendaService = async (): Promise<
  EmpresaComAgenda[]
> => {
  const [credenciais, ativas] = await Promise.all([
    GoogleCredential.findAll({
      // Com alias: `[[Company, ...]]` sem ele falha com "Unable to find a
      // valid association for model 'Company'".
      include: [{ model: Company, as: "company", attributes: ["id", "name"] }]
    }),
    Company.findAll({
      where: { status: true },
      attributes: ["id", "name"]
    })
  ]);

  await preencherNomesQueFaltam(credenciais);

  const porEmpresa = new Map(credenciais.map(c => [c.companyId, c]));
  const nomes = new Map<number, string>();
  ativas.forEach(c => nomes.set(c.id, c.name));
  credenciais.forEach(c => {
    if (!nomes.has(c.companyId)) {
      nomes.set(c.companyId, c.company?.name || `Empresa ${c.companyId}`);
    }
  });

  return [...nomes.entries()]
    .map(([companyId, companyName]) => {
      const c = porEmpresa.get(companyId);
      return {
        companyId,
        companyName: companyName || `Empresa ${companyId}`,
        conectada: Boolean(c),
        email: c?.googleEmail || null,
        calendarId: c?.calendarId || null,
        calendarNome: c?.calendarName || null,
        podeMarcarCompromisso: Boolean(c && temEscopoDeEscrita(c.scopes))
      };
    })
    .sort((a, b) => a.companyName.localeCompare(b.companyName, "pt-BR"));
};

/**
 * A conta compartilhada: a que mais empresas usam (hoje destaqueseapi, 31 de
 * 32), preferindo uma conexão com escrita e a mais recente. É dela que sai a
 * autorização da empresa que nunca conectou.
 */
const credencialDeReferencia = async (): Promise<GoogleCredential | null> => {
  const todas = await GoogleCredential.findAll();
  if (todas.length === 0) return null;

  const uso = new Map<string, number>();
  todas.forEach(c => {
    if (c.googleEmail) uso.set(c.googleEmail, (uso.get(c.googleEmail) || 0) + 1);
  });

  return (
    [...todas]
      .filter(c => c.refreshToken)
      .sort(
        (a, b) =>
          (uso.get(b.googleEmail) || 0) - (uso.get(a.googleEmail) || 0) ||
          Number(temEscopoDeEscrita(b.scopes)) -
            Number(temEscopoDeEscrita(a.scopes)) ||
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      )[0] || null
  );
};

const exigirReferencia = async (): Promise<GoogleCredential> => {
  const referencia = await credencialDeReferencia();
  if (!referencia) {
    throw new AppError(
      "Nenhuma conta Google conectada ainda. Conecte a agenda em alguma empresa primeiro.",
      400
    );
  }
  return referencia;
};

/** Agendas que a empresa pode usar: as da conta dela, ou as da compartilhada. */
export const AdminListarAgendasService = async (
  companyId: number
): Promise<GoogleCalendarInfo[]> => {
  const propria = await GoogleCredential.findOne({ where: { companyId } });
  const credential = propria || (await exigirReferencia());
  const accessToken = await tokenValido(credential);
  return listarAgendas(accessToken);
};

/**
 * Escolhe a agenda da empresa; sem conexão, cria uma com a autorização da
 * conta compartilhada. Copiar o refresh token é seguro: desconectar uma
 * empresa só apaga a linha dela (`DesconectarGoogleCalendarService`), não
 * revoga nada no Google.
 */
export const AdminEscolherAgendaService = async (
  companyId: number,
  calendarId: string
): Promise<GoogleCalendarStatus> => {
  const empresa = await Company.findByPk(companyId, { attributes: ["id"] });
  if (!empresa) {
    throw new AppError("Empresa não encontrada.", 404);
  }

  const propria = await GoogleCredential.findOne({ where: { companyId } });
  if (!propria) {
    const referencia = await exigirReferencia();
    await GoogleCredential.create({
      companyId,
      googleEmail: referencia.googleEmail,
      refreshToken: referencia.refreshToken,
      scopes: referencia.scopes,
      calendarId: "primary"
    });
  }

  try {
    return await EscolherAgendaService(companyId, calendarId);
  } catch (err) {
    // A conexão nova sem agenda escolhida não pode ficar para trás.
    if (!propria) {
      await GoogleCredential.destroy({ where: { companyId } });
    }
    throw err;
  }
};

/**
 * Empresa que escolheu a agenda antes de 2026-12-04 tem só o id gravado (um
 * código de 90 caracteres), e a tela central ficava ilegível com ele. Aqui o
 * nome é buscado no Google UMA vez por conta conectada (quase todas dividem a
 * mesma conta, então é uma ida só) e gravado, para não buscar de novo.
 *
 * Nunca lança: sem o nome, a tela mostra o id, como antes.
 */
const preencherNomesQueFaltam = async (
  credenciais: GoogleCredential[]
): Promise<void> => {
  const semNome = credenciais.filter(c => c.calendarId && !c.calendarName);
  if (semNome.length === 0) return;

  const porConta = new Map<string, GoogleCredential[]>();
  semNome.forEach(c => {
    const chave = c.googleEmail || `empresa-${c.companyId}`;
    porConta.set(chave, [...(porConta.get(chave) || []), c]);
  });

  for (const [conta, grupo] of porConta) {
    try {
      const accessToken = await tokenValido(grupo[0]);
      const agendas = await listarAgendas(accessToken);
      const nomePorId = new Map(
        (agendas || []).map(a => [a.id, a.nome] as [string, string])
      );

      for (const c of grupo) {
        const nome = nomePorId.get(c.calendarId);
        if (!nome) continue;
        // eslint-disable-next-line no-await-in-loop
        await c.update({ calendarName: nome });
      }
    } catch (err) {
      logger.warn(
        `[google-calendar] não foi possível buscar os nomes das agendas da conta ${conta}: ${
          (err as Error)?.message
        }`
      );
    }
  }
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
