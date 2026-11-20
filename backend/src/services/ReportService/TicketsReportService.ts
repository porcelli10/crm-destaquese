import { Op, literal, QueryTypes } from "sequelize";

import sequelize from "../../database";
import {
  origemPorDiaSelect,
  voltaramSelect,
  ultimoLeadSelect,
  resumirOrigemPorDia,
  resumirVoltaram,
  resumirUltimoLead
} from "./origemNoTempo";
import { PLATAFORMAS_DE_ORIGEM } from "../../helpers/plataformasDeOrigem";
import { ORIGENS_DO_LEAD } from "../../helpers/origemDoLeadManual";

import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Queue from "../../models/Queue";
import User from "../../models/User";
import Tag from "../../models/Tag";
import Whatsapp from "../../models/Whatsapp";
import {
  CLASSE_SQL,
  ClasseDeAtendimento,
  GUARDA_DE_ENVIO,
  condicaoDeCanal,
  enviosCte,
  resumirCanais,
  toCanalDeResposta
} from "./canalDeResposta";
import {
  AGENDOU_SQL,
  agendamentoCte,
  agendamentoSelect,
  INICIO_DA_METRICA,
  comparacaoEhConfiavel,
  condicaoDeAgendamento,
  taxaDeAgendamento,
  toFiltroDeAgendamento,
  variacaoEmPontos
} from "./agendamento";
import {
  equipamentoCte,
  equipamentoPorTicketSql,
  equipamentoSelect,
  resumirEquipamentos
} from "./equipamentoDoAgendamento";
import {
  ENTRADA_NO_SUPORTE,
  esperaCte,
  esperaSelect,
  INICIO_DA_ESPERA,
  PARADO_NO_SUPORTE,
  PRIMEIRA_RESPOSTA_HUMANA,
  condicaoDeEspera,
  toFiltroDeEspera
} from "./esperaNoSuporte";
import {
  PLATAFORMA_SQL,
  ROTULO_SQL,
  TEM_ORIGEM_SQL,
  ANUNCIO_ID_SQL,
  condicaoDeCampanha,
  condicaoDePagina,
  condicaoDeResultado,
  fechamentoSelect,
  origemCte,
  origemPorTicketSql,
  resumirCampanhas,
  resumirPaginas,
  EH_COLUNA_DE_FECHAMENTO,
  resumirFechamento,
  resumirFechamentoTotal,
  resumirMotivosPorOrigem,
  toCampanhas,
  toPaginas,
  toFiltroDeResultado
} from "./fechamentoPorOrigem";
import periodoAnterior from "../../helpers/periodoAnterior";
import { resumirVendas, vendasCte, vendasNoPeriodoCte, vendasSelect } from "./vendas";
import { funilCte, funilSelect, resumirFunil, FunilDoPeriodo } from "./funilDoPeriodo";
import { EH_COLUNA_DE_AGENDAMENTO_TAG, EH_COLUNA_DE_FALTA_TAG } from "./agendamento";
import {
  agendamentoNoPeriodoSelect,
  fechamentoNoPeriodoSelect,
  resumirAgendamentoNoPeriodo,
  resumirFechamentoNoPeriodo,
  taxaPorAtividade
} from "./agendamentoNoPeriodo";
import {
  messageTimesCtes,
  messageTimesSelect,
  parseMessageTimes,
  toNumber,
  toMinutes
} from "./messageTimes";

// O filtro de plataforma aceita também as origens ditas à mão no card: desde
// 2026-09-29 elas viram plataforma no relatório (ver MANUAL_VENCE_SQL). Lista
// FECHADA do mesmo jeito — o valor entra em SQL cru.
const PLATAFORMAS_DO_RELATORIO: string[] = Array.from(
  new Set<string>([...PLATAFORMAS_DE_ORIGEM, ...ORIGENS_DO_LEAD])
);

export interface TicketsReportRequest {
  /** "yes" | "no" — virou agendamento (ver ReportService/agendamento.ts). */
  scheduled?: string;
  /** "waiting" — parado na coluna Suporte sem resposta de atendente. */
  supportWait?: string;
  companyId: number;
  dateFrom?: string;
  dateTo?: string;
  tagIds?: any;
  tagMode?: string;
  queueIds?: any;
  userIds?: any;
  whatsappIds?: any;
  closeReasonIds?: any;
  platforms?: any;
  /** Nomes de campanha, como a tabela "Fechamento por campanha" os rotula. */
  campaigns?: any;
  /** Páginas do site (TicketOrigins.pagina), como "ibtechmanaus.com/iphones". */
  pages?: any;
  /** "ganho" | "perda" | "neutro" | "sem_motivo" — ver fechamentoPorOrigem. */
  outcome?: string;
  answeredVia?: any;
  status?: string;
  pageNumber?: string;
  /** Linhas por página, escolhido na tela. Ver `tamanhoDaPagina`. */
  pageSize?: string | number;
}

export interface TicketsReportRow {
  id: number;
  status: string;
  createdAt: Date;
  contactName: string;
  contactNumber: string;
  whatsappName: string | null;
  channel: string | null;
  queueName: string | null;
  queueColor: string | null;
  userName: string | null;
  // O nome COPIADO no fechamento, não lido por join: renomear o motivo depois
  // não reescreve o que já foi fechado.
  closeReason: string | null;
  closeNote: string | null;
  /**
   * O desfecho do motivo (ganho/perda/neutro), pela MESMA expressão do cartão
   * "Fecharam, vindos de campanha". Nulo sem motivo registrado.
   */
  outcome: string | null;
  /**
   * De onde o lead veio — plataforma e campanha, pelas MESMAS expressões da
   * tabela de campanhas. Nulo quando não há origem conhecida.
   */
  origin: { platform: string; campaign: string | null } | null;
  // Por onde a resposta saiu. Vem classificado do banco, pela MESMA expressão
  // que alimenta os cartões do resumo — ver `canalDeResposta`.
  answeredVia: ClasseDeAtendimento;
  /** Virou agendamento — pela MESMA expressão do cartão do resumo. */
  scheduled: boolean;
  /** Produto, marca e modelo anotados no card (nulo sem nenhum dos três). */
  equipment: {
    product: string | null;
    brand: string | null;
    model: string | null;
  } | null;
  /** Minutos na coluna Suporte até a 1ª resposta humana (ou até agora). */
  supportWait: number | null;
  /** Está parado no Suporte agora, sem resposta de atendente. */
  supportWaiting: boolean;
  tags: { id: number; name: string; color: string }[];
  firstResponse: number | null;
  lastMessageAt: Date | null;
}

export interface TicketsReportResponse {
  tickets: TicketsReportRow[];
  count: number;
  hasMore: boolean;
  pageSize: number;
  /** Nulos a partir da segunda página — ver o comentário no serviço. */
  summary: any;
  charts: any;
}

/** Padrão histórico da tela. Mexer aqui muda o que quem não escolhe recebe. */
export const PAGE_SIZE = 30;

/**
 * Teto de linhas por página.
 *
 * 100 e não "o que a tela pedir": o número vem da query string, e um
 * `pageSize=999999` faria o servidor montar todos os atendimentos do período
 * num JSON só — são 1.493 numa consulta comum da IBTECH, e a base inteira
 * dela tem 6.522. A tela oferece 30, 50 e 100.
 *
 * Mesmo vocabulário da tela de Estoque, que trocou rolagem por páginas em
 * 19/08 — e pela mesma razão: o rodapé precisa dizer "1–30 de 1.493", e uma
 * lista que só cresce não sabe onde está.
 */
export const PAGINA_MAXIMA = 100;

const tamanhoDaPagina = (pageSize?: string | number): number => {
  const n = Number(pageSize);
  if (!Number.isFinite(n) || n < 1) return PAGE_SIZE;
  return Math.min(Math.floor(n), PAGINA_MAXIMA);
};

const STATUSES = ["open", "pending", "closed"];

/**
 * Ids chegam pela query string (string, array, lixo). Vira inteiro positivo ou
 * não entra. Toda a cláusula WHERE deste serviço é SQL cru — nada aqui pode
 * passar sem checagem.
 */
const toIds = (value: any): number[] => {
  if (value === undefined || value === null || value === "") return [];
  const list = Array.isArray(value) ? value : [value];
  return list
    .map(id => Number(id))
    .filter(id => Number.isInteger(id) && id > 0);
};

// O formato sozinho deixava passar "2026-13-45": o Postgres recusava a data e
// a tela recebia um erro 500. Agora a data tem de existir no calendário; a
// que não existe é tratada como ausente.
const isDate = (value: any): boolean => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const data = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(data.getTime()) && data.toISOString().slice(0, 10) === value
  );
};

/**
 * Plataformas de origem, conferidas contra a lista FECHADA do helper.
 *
 * Elas entram em SQL cru como texto entre aspas, então a lista de permitidos é
 * a proteção — a mesma régua dos status, que também são comparados contra uma
 * lista em vez de escapados. Valor fora da lista simplesmente não entra.
 */
const toPlatforms = (value: any): string[] => {
  if (value === undefined || value === null || value === "") return [];
  const list = Array.isArray(value) ? value : [value];
  return list
    .map(p => String(p).toLowerCase())
    .filter(p => PLATAFORMAS_DO_RELATORIO.includes(p));
};

/**
 * O filtro tem UMA implementação, em SQL cru, e as duas consultas do relatório
 * a reaproveitam: a listagem paginada (via `literal`, dentro do Sequelize) e a
 * consulta de agregados. Duas implementações divergiriam, e um resumo que não
 * bate com a lista embaixo dele é pior do que não ter resumo.
 *
 * `alias` é o nome que a tabela de tickets recebe no SQL de quem chama.
 */
const buildWhere = (params: TicketsReportRequest, alias = "Ticket"): string => {
  const t = `"${alias}"`;
  const parts: string[] = [
    `${t}."companyId" = ${Number(params.companyId)}`,
    // Conversa IMPORTADA do app do celular não é atendimento desta operação.
    // Os tickets nascem sem atendente, e "IA" na tela quer dizer
    // `userId IS NULL` — contá-los inflaria justamente a métrica pela qual a
    // operação se mede.
    `${t}."importedHistory" = false`
  ];

  if (params.status && STATUSES.includes(params.status)) {
    parts.push(`${t}."status" = '${params.status}'`);
  }

  const queues = toIds(params.queueIds);
  if (queues.length) parts.push(`${t}."queueId" IN (${queues.join(",")})`);

  const users = toIds(params.userIds);
  if (users.length) parts.push(`${t}."userId" IN (${users.join(",")})`);

  const whatsapps = toIds(params.whatsappIds);
  if (whatsapps.length)
    parts.push(`${t}."whatsappId" IN (${whatsapps.join(",")})`);

  // Filtra pelo VÍNCULO e não pelo texto: corrigir uma digitação no cadastro
  // não pode partir o mesmo motivo em dois filtros diferentes. É também por
  // isso que a exclusão de motivo só DESATIVA — apagar zeraria este id (a FK é
  // `SET NULL`) e os atendimentos sumiriam do filtro sem sumir do gráfico.
  const closeReasons = toIds(params.closeReasonIds);
  if (closeReasons.length)
    parts.push(`${t}."closeReasonId" IN (${closeReasons.join(",")})`);

  // O relatório é sobre o atendimento, então o período corta pela abertura do
  // ticket. O fuso é o mesmo do resto da aplicação (config/database.ts).
  //
  // Com o filtro "parados no Suporte" ligado o período NÃO corta: "quem está
  // esperando AGORA" não tem data — um card parado desde julho continua parado
  // quando se olha agosto. O cartão já conta assim desde 2026-08-25; o filtro
  // seguia cortando pela data, e clicar nele trazia MENOS linhas do que o
  // número logo acima.
  const soOsParados = Boolean(toFiltroDeEspera(params.supportWait));
  if (!soOsParados && isDate(params.dateFrom)) {
    parts.push(`${t}."createdAt" >= '${params.dateFrom} 00:00:00-03:00'`);
  }
  if (!soOsParados && isDate(params.dateTo)) {
    parts.push(`${t}."createdAt" <= '${params.dateTo} 23:59:59.999-03:00'`);
  }

  // Filtro por plataforma de origem (google, meta, site, tiktok...).
  //
  // A subconsulta usa a MESMA expressão de precedência do gráfico: um
  // atendimento que tem referral da Meta E marcador de texto conta como Meta
  // nos dois lugares. Sem isso, filtrar "Google" traria conversas que o
  // gráfico mostra como Meta — e nada acusaria a contradição.
  const plataformas = toPlatforms(params.platforms);
  if (plataformas.length) {
    const lista = plataformas.map(p => `'${p}'`).join(",");
    parts.push(
      `${t}."id" IN (
         SELECT t2."id" FROM "Tickets" t2
           LEFT JOIN "TicketReferrals" r2 ON r2."ticketId" = t2."id"
           LEFT JOIN "TicketOrigins"  o2 ON o2."ticketId" = t2."id"
          WHERE ${PLATAFORMA_SQL("t2", "r2", "o2")} IN (${lista})
       )`
    );
  }

  // Filtro por CAMPANHA — os nomes que a tabela "Fechamento por campanha"
  // mostra. A condição usa a MESMA expressão de rótulo que agrupa aquela
  // tabela: escolher "ECONOMIZE NO REPARO..." no filtro tem de devolver
  // exatamente os leads que a linha dela soma. O texto é livre (é a primeira
  // linha do anúncio) e entra em hex — ver `literalDeTexto`.
  const campanhas = toCampanhas(params.campaigns);
  if (campanhas.length) parts.push(condicaoDeCampanha(campanhas, alias));

  // Filtro por PÁGINA do site de onde veio o clique (TicketOrigins.pagina).
  const paginas = toPaginas(params.pages);
  if (paginas.length) parts.push(condicaoDePagina(paginas, alias));

  // Filtro por RESULTADO do motivo (ganho, perda, não conta, finalizado sem
  // motivo). Mesma expressão do cartão e da coluna da tabela: "quais
  // fecharam?" precisa devolver a lista que o número acima dela conta.
  const resultado = toFiltroDeResultado(params.outcome);
  if (resultado) parts.push(condicaoDeResultado(resultado, alias));

  // Por onde a equipe respondeu: celular, CRM, os dois ou nenhum dos dois.
  //
  // A condição sai do mesmo módulo que classifica o atendimento no resumo e na
  // coluna da tabela. Sem isso, filtrar "só pelo celular" traria uma lista que
  // não bate com o cartão logo acima dela.
  const canal = toCanalDeResposta(params.answeredVia);
  if (canal) parts.push(`(${condicaoDeCanal(canal, alias)})`);

  // Virou agendamento? A condição sai do mesmo módulo que alimenta o cartão e
  // a coluna da tabela — filtrar "só quem agendou" e receber uma lista que não
  // bate com o número logo acima dela é a contradição que esta tela não pode
  // produzir.
  const agendou = toFiltroDeAgendamento(params.scheduled);
  if (agendou) parts.push(condicaoDeAgendamento(agendou, alias));

  // Parados na coluna Suporte, sem resposta de gente. Mesma expressão do
  // cartão: quem clica no filtro tem de receber exatamente os que o número
  // acima dele conta.
  const espera = toFiltroDeEspera(params.supportWait);
  if (espera) parts.push(condicaoDeEspera(espera, alias));

  const tags = toIds(params.tagIds);
  if (tags.length) {
    const ids = tags.join(",");
    // "todas" exige as N etiquetas no mesmo ticket; "qualquer" basta uma.
    // Subconsulta em vez de trazer ids para o Node: a lista de tickets com uma
    // etiqueta comum passa de 300 já nesta base.
    const sub =
      params.tagMode === "all"
        ? `SELECT tt."ticketId" FROM "TicketTags" tt WHERE tt."tagId" IN (${ids}) ` +
          `GROUP BY tt."ticketId" HAVING COUNT(DISTINCT tt."tagId") = ${tags.length}`
        : `SELECT DISTINCT tt."ticketId" FROM "TicketTags" tt WHERE tt."tagId" IN (${ids})`;
    parts.push(`${t}."id" IN (${sub})`);
  }

  return parts.join(" AND ");
};

/**
 * Atendimentos que tiveram CONVERSA no período — não os que começaram nele.
 *
 * O resto da tela corta por `Ticket."createdAt"`, que responde "quantas
 * conversas nasceram aqui". Numa operação em que o ticket quase nunca é
 * fechado, o cliente que escreve hoje cai no atendimento que já existia, e a
 * pergunta que o gestor faz — "quanto trabalho houve hoje?" — não é a que o
 * corte por abertura responde. Medido em 26/08/2026, nos 7 dias anteriores:
 *
 *   Jacell     148 abertos de 178 com conversa (83%)
 *   IBTECH     435 de 629 (69%)
 *   RaphaTech   83 de 278 (30%)
 *   Tupã        19 de 180 (11%)  <- e, no dia, 375 mensagens com ZERO abertos
 *
 * Os DEMAIS filtros continuam valendo (é o `whereSemData`): quem escolheu uma
 * conexão quer o movimento daquela conexão. Só o corte de data sai do ticket e
 * vai para a MENSAGEM.
 *
 * Mensagem importada não é movimento — e a data já a excluiria de qualquer
 * forma, porque o histórico entra com `createdAt` retrodatado.
 */
const movimentoSelect = (
  params: TicketsReportRequest,
  whereSemData: string
): string => {
  const janela: string[] = [];
  if (isDate(params.dateFrom)) {
    janela.push(`mov."createdAt" >= '${params.dateFrom} 00:00:00-03:00'`);
  }
  if (isDate(params.dateTo)) {
    janela.push(`mov."createdAt" <= '${params.dateTo} 23:59:59.999-03:00'`);
  }

  // Sem período não existe "no período": o número seria "todo atendimento que
  // já trocou alguma mensagem", que é quase o total e não responde nada — e
  // custaria varrer a tabela inteira de mensagens para dizer isso.
  if (!janela.length) return `NULL::bigint AS "withActivity"`;

  // `mov` e não `m`: as condições do `whereSemData` trazem subconsultas com
  // aliases próprios (`m_c`, `msup`), e um alias repetido aqui as prenderia à
  // mensagem de fora em vez de ao ticket.
  // "Vinham de antes" sai da MESMA passada: atendimentos com conversa no
  // período que foram abertos antes dele. A tela calculava "com conversa menos
  // abertos no período", que subtrai conjuntos diferentes (aberto no período
  // sem mensagem nenhuma entra num e não no outro) e mostrava menos do que há.
  const deAntes = isDate(params.dateFrom)
    ? `count(DISTINCT mov."ticketId") FILTER (WHERE "Ticket"."createdAt" < '${params.dateFrom} 00:00:00-03:00')`
    : "NULL";

  // Dos que vinham de antes e conversaram no período, quantos FECHARAM nele
  // (Fábio, 09/10/2026): entraram na coluna de fechamento ou finalizaram com
  // motivo Ganho dentro da janela; Perda explícita não conta. É a "segunda
  // chance" (reativação/follow-up) — eles já contam no funil do período em
  // que chegaram, aqui é só quanto a reativação rende.
  const janelaTt = janela.map((c) => c.replace(/mov\."createdAt"/g, `tt."createdAt"`)).join(" AND ");
  const janelaTe = janela.map((c) => c.replace(/mov\."createdAt"/g, `te."createdAt"`)).join(" AND ");
  const deAntesFecharam = isDate(params.dateFrom)
    ? `count(DISTINCT mov."ticketId") FILTER (WHERE "Ticket"."createdAt" < '${params.dateFrom} 00:00:00-03:00'
         AND NOT EXISTS (SELECT 1 FROM "TicketCloseReasons" crx WHERE crx."id" = "Ticket"."closeReasonId" AND crx."outcome" = 'perda')
         AND (
           EXISTS (SELECT 1 FROM "TicketTags" tt
                     JOIN "Tags" tg ON tg."id" = tt."tagId"
                     JOIN "Pipelines" pt ON pt."id" = tg."pipelineId"
                    WHERE tt."ticketId" = "Ticket"."id" AND tg."companyId" = ${Number(params.companyId)} AND tg."kanban" = 1
                      AND ${EH_COLUNA_DE_FECHAMENTO("tg", "pt")}
                      AND ${janelaTt})
           OR EXISTS (SELECT 1 FROM "TicketEvents" te
                       JOIN "TicketCloseReasons" crg ON crg."id" = "Ticket"."closeReasonId" AND crg."outcome" = 'ganho'
                      WHERE te."ticketId" = "Ticket"."id" AND te."companyId" = ${Number(params.companyId)} AND te."type" = 'closed'
                        AND ${janelaTe})
         ))`
    : "NULL";

  return `(
      SELECT json_build_object(
               'total', count(DISTINCT mov."ticketId"),
               'deAntes', ${deAntes},
               'deAntesFecharam', ${deAntesFecharam}
             )
        FROM "Messages" mov
        JOIN "Tickets" AS "Ticket" ON "Ticket"."id" = mov."ticketId"
       WHERE ${whereSemData}
         AND mov."companyId" = ${Number(params.companyId)}
         AND NOT mov."importedHistory"
         AND ${janela.join(" AND ")}
    ) AS "withActivity"`;
};

/**
 * Resumo e gráficos numa consulta só. Os tempos vêm de `messageTimes`, o mesmo
 * módulo que o Dashboard usa — ver lá o porquê de medir pela mensagem.
 */
const aggregate = async (params: TicketsReportRequest) => {
  const where = buildWhere(params);

  /*
   * O MESMO recorte, sem o corte de datas.
   *
   * Serve a "Parados no Suporte", que é uma pergunta do AGORA e não da janela:
   * um card parado desde julho continua parado quando se olha agosto. Os
   * demais filtros ficam — quem escolheu uma conexão quer a fila daquela
   * conexão —, só as datas saem.
   */
  const whereSemData = buildWhere({
    ...params,
    dateFrom: undefined,
    dateTo: undefined
  });

  const query = `
    WITH filtered AS (
      SELECT "Ticket"."id", "Ticket"."status", "Ticket"."createdAt",
             "Ticket"."userId", "Ticket"."contactId",
             "Ticket"."closeReasonId", "Ticket"."closeReason", "Ticket"."leadSource",
             "Ticket"."value", "Ticket"."pipelineId",
             "Ticket"."commissionAmount", "Ticket"."commissionUserId"
      FROM "Tickets" AS "Ticket"
      WHERE ${where}
    ),
    filaAgora AS (
      SELECT "Ticket"."id", "Ticket"."status", "Ticket"."createdAt"
      FROM "Tickets" AS "Ticket"
      WHERE ${whereSemData}
    ),
    ${messageTimesCtes("filtered", Number(params.companyId))},
    ${enviosCte("filtered", Number(params.companyId))},
    ${esperaCte("filtered", "filaAgora", Number(params.companyId))},
    ${agendamentoCte("filtered")},
    ${equipamentoCte(Number(params.companyId))},
    ${origemCte("filtered", Number(params.companyId))},
    ${funilCte("filtered", Number(params.companyId), isDate(params.dateFrom) ? params.dateFrom : undefined, isDate(params.dateTo) ? params.dateTo : undefined)},
    ${vendasNoPeriodoCte("filaAgora", Number(params.companyId), isDate(params.dateFrom) ? params.dateFrom : undefined, isDate(params.dateTo) ? params.dateTo : undefined)},
    ${vendasCte("filtered", Number(params.companyId))}
    SELECT
      (SELECT count(*) FROM filtered) AS "total",
      -- Quantas colunas do funil têm cada papel (marcado OU reconhecido pelo
      -- nome). Zero em 'closed' = o relatório vai contar 0 fechamentos e a
      -- tela precisa dizer que é configuração, não resultado.
      (SELECT json_build_object(
         'closed',    count(*) FILTER (WHERE ${EH_COLUNA_DE_FECHAMENTO("tg", "p")}),
         'scheduled', count(*) FILTER (WHERE ${EH_COLUNA_DE_AGENDAMENTO_TAG("tg")}),
         'noShow',    count(*) FILTER (WHERE ${EH_COLUNA_DE_FALTA_TAG("tg")}),
         'lost',      count(*) FILTER (WHERE tg."papel" = 'lost')
       ) FROM "Tags" tg JOIN "Pipelines" p ON p."id" = tg."pipelineId"
        WHERE tg."companyId" = ${Number(params.companyId)} AND tg."kanban" = 1) AS "kanbanRoles",
      -- Funil de COORTE (09/10/2026): dos que chegaram no período, agendaram
      -- e fecharam — qualquer data. Ver funilDoPeriodo.ts.
      ${funilSelect()},
      -- Vendas: valor lançado no card que está na coluna de fechamento do
      -- funil — a MESMA condição que dispara o Purchase para a Meta. Desde
      -- 2026-11-20 o dinheiro corta pela data da VENDA; só a taxa é coorte.
      ${vendasSelect()},
      -- Atendimentos com conversa no período, contra os que começaram nele.
      ${movimentoSelect(params, whereSemData)},
      -- Régua por EVENTO (07/10/2026): agendaram no período (campo criado ou
      -- entrou na coluna) ÷ conversaram no período; e o fechamento geral.
      ${agendamentoNoPeriodoSelect(Number(params.companyId), whereSemData, isDate(params.dateFrom) ? params.dateFrom : undefined, isDate(params.dateTo) ? params.dateTo : undefined)},
      ${fechamentoNoPeriodoSelect(Number(params.companyId), whereSemData, isDate(params.dateFrom) ? params.dateFrom : undefined, isDate(params.dateTo) ? params.dateTo : undefined)},
      (SELECT count(*) FROM filtered WHERE "status" = 'open') AS "open",
      (SELECT count(*) FROM filtered WHERE "status" = 'pending') AS "pending",
      (SELECT count(*) FROM filtered WHERE "status" = 'closed') AS "closed",
      (SELECT count(DISTINCT "contactId") FROM filtered) AS "contacts",
      (SELECT count(*) FROM filtered WHERE "userId" IS NULL) AS "aiHandled",
      (SELECT count(*) FROM filtered WHERE "userId" IS NOT NULL) AS "humanHandled",
      -- Virou agendamento (campo do agente OU coluna do Kanban). EXISTS e não
      -- JOIN: quem tem os dois sinais contaria 2 e o total passaria do total
      -- de atendimentos.
      ${agendamentoSelect()}
      -- O QUE foi agendado: produto (tipo de equipamento) e marca, lidos dos
      -- campos do card que o agente grava junto da data.
      ${equipamentoSelect()}
      -- Espera na coluna Suporte: dois numeros, porque sao duas perguntas
      -- diferentes (ver o modulo esperaNoSuporte.ts). Saem da CTE supw e
      -- nao de subconsultas correlacionadas: direto nos agregados, o Postgres
      -- avaliava a mesma expressao seis vezes por ticket e a consulta levava
      -- 5,0 s na IBTECH.
      ${esperaSelect()}
${messageTimesSelect()},
      (SELECT coalesce(json_agg(d ORDER BY d.dia), '[]'::json) FROM (
        SELECT f."createdAt"::date AS dia,
               count(*) FILTER (WHERE f."userId" IS NULL)     AS ia,
               count(*) FILTER (WHERE f."userId" IS NOT NULL) AS humano
        FROM filtered f GROUP BY 1
      ) d) AS "daily",
      (SELECT coalesce(json_agg(r ORDER BY r.dia), '[]'::json) FROM (
        SELECT dia,
               percentile_cont(0.5) WITHIN GROUP (ORDER BY minutos) AS mediana,
               count(*) AS amostra
        FROM resp GROUP BY dia
      ) r) AS "dailyResponse",
      -- Onde a equipe respondeu, POR ATENDIMENTO. O LEFT JOIN é o que faz o
      -- atendimento sem resposta nenhuma aparecer como 'none' em vez de sumir:
      -- 2.017 dos 4.771 do último mês estão nessa situação, e um gráfico que
      -- os escondesse faria o celular parecer maior do que é.
      (SELECT coalesce(json_agg(ch), '[]'::json) FROM (
        SELECT classe, count(*) AS total FROM (
          SELECT ${CLASSE_SQL(
            'e."celular"',
            'e."crm"',
            'e."ia"',
            'e."sem_autoria"',
            'e."fora"'
          )} AS classe
          FROM filtered f
          LEFT JOIN env e ON e."ticketId" = f."id"
        ) c GROUP BY 1
      ) ch) AS "answerChannel",
      -- As mesmas respostas contadas por MENSAGEM. O atendimento diz "onde
      -- esta conversa foi tocada"; a mensagem diz "quanto do trabalho passa
      -- por cada lado" — uma conversa de 40 respostas pelo celular e uma de 1
      -- pelo CRM contam igual no primeiro e muito diferente no segundo.
      (SELECT count(*) FROM envm WHERE vale AND "origin" = 'phone')  AS "msgPhone",
      (SELECT count(*) FROM envm WHERE vale AND "origin" = 'user')   AS "msgCrm",
      (SELECT count(*) FROM envm WHERE vale AND "origin" = 'ai')     AS "msgAi",
      (SELECT count(*) FROM envm WHERE vale AND "origin" = 'system') AS "msgSystem",
      -- A cobertura, colada ao número como no gráfico de motivos: resposta
      -- anterior a 07/08/2026 não tem autoria registrada, e sem esta linha a
      -- repartição se leria como se cobrisse tudo.
      (SELECT count(*) FROM envm WHERE vale AND "origin" IS NULL) AS "msgUnknown",
      -- Respostas que existem mas não são atendimento desta operação (vieram
      -- de importação). Elas não entram em percentual nenhum — só evitam que
      -- a tela chame de "sem resposta" uma conversa que o cliente respondeu.
      (SELECT count(*) FROM envm WHERE NOT vale) AS "msgImported",
      (SELECT coalesce(json_agg(dc ORDER BY dc.dia), '[]'::json) FROM (
        -- O eixo é o dia da RESPOSTA, não o da abertura do atendimento: a
        -- pergunta aqui é "quando a equipe usou o painel", e uma conversa
        -- aberta na segunda respondida na sexta pertence à sexta.
        SELECT "createdAt"::date AS dia,
               count(*) FILTER (WHERE "origin" = 'phone') AS celular,
               count(*) FILTER (WHERE "origin" = 'user')  AS crm,
               count(*) FILTER (WHERE "origin" = 'ai')    AS ia
        FROM envm
        WHERE vale AND "origin" IN ('phone', 'user', 'ai')
        GROUP BY 1
      ) dc) AS "dailyChannel",
      -- Por atendente, SÓ o lado CRM: o eco do celular não tem autor, e
      -- inventar um apontaria o nome errado. Ver canalDeResposta.ts.
      (SELECT coalesce(json_agg(ag ORDER BY ag.respostas DESC), '[]'::json) FROM (
        SELECT u."id", u."name",
               count(*) AS respostas,
               count(DISTINCT em."ticketId") AS atendimentos
        FROM envm em
        JOIN "Users" u ON u."id" = em."userId"
        WHERE em.vale AND em."origin" = 'user'
        GROUP BY 1, 2
      ) ag) AS "byAgent",
      (SELECT coalesce(json_agg(g ORDER BY g.total DESC), '[]'::json) FROM (
        -- DISTINCT: TicketTags não tem índice único, e um vínculo gravado
        -- duas vezes contava o mesmo atendimento em dobro na barra.
        SELECT tag."id", tag."name", tag."color", count(DISTINCT f."id") AS total
        FROM filtered f
        JOIN "TicketTags" tt ON tt."ticketId" = f."id"
        JOIN "Tags" tag ON tag."id" = tt."tagId"
        GROUP BY 1, 2, 3
      ) g) AS "byTag",
      -- Origem em anúncio (Click-to-WhatsApp): quem a MESMA régua da
      -- repartição por plataforma põe em "meta". Contar o referral cru daria
      -- um número diferente da fatia "Meta" sempre que alguém corrigisse a
      -- origem à mão no card (ver MANUAL_VENCE_SQL).
      (SELECT count(*) FROM filtered f
        JOIN "TicketReferrals" r ON r."ticketId" = f."id"
        LEFT JOIN "TicketOrigins" o ON o."ticketId" = f."id"
        WHERE ${PLATAFORMA_SQL("f", "r", "o")} = 'meta') AS "fromAds",
      -- Quantos dos finalizados têm motivo. A cobertura vai colada ao gráfico:
      -- um gráfico de motivos que não diz quantos ficaram de fora convida a
      -- ler a maior barra como "o que mais acontece", quando pode ser só o
      -- pedaço que alguém preencheu.
      (SELECT count(*) FROM filtered
        WHERE "status" = 'closed'
          AND ("closeReasonId" IS NOT NULL OR "closeReason" IS NOT NULL))
        AS "closedWithReason",
      (SELECT coalesce(json_agg(m ORDER BY m.total DESC), '[]'::json) FROM (
        -- Agrupa pelo VÍNCULO e rotula pelo nome ATUAL do motivo; a fotografia
        -- guardada na linha é o resgate para o caso de o vínculo ter se
        -- perdido. Agrupar pelo texto racharia a barra a cada renomeação.
        SELECT f."closeReasonId" AS id,
               coalesce(cr."name", f."closeReason") AS nome,
               count(*) AS total
        FROM filtered f
        LEFT JOIN "TicketCloseReasons" cr ON cr."id" = f."closeReasonId"
        WHERE f."status" = 'closed'
          AND (f."closeReasonId" IS NOT NULL OR f."closeReason" IS NOT NULL)
        GROUP BY 1, 2
      ) m) AS "byCloseReason",
      -- Quantos vieram de QUALQUER origem conhecida (anúncio da Meta ou
      -- marcador de texto). Substitui o antigo "veio de anúncio", que contava
      -- só a Meta e passou a subcontar no dia em que o Google entrou.
      (SELECT count(*) FROM filtered f
        LEFT JOIN "TicketReferrals" r ON r."ticketId" = f."id"
        LEFT JOIN "TicketOrigins"  o ON o."ticketId" = f."id"
        WHERE ${TEM_ORIGEM_SQL("f", "r", "o")}) AS "withOrigin",
      -- A repartição por plataforma vai no RESUMO, e não é derivada do
      -- gráfico: o gráfico corta nos maiores para caber na tela, e uma dica
      -- calculada em cima dele mentiria assim que houvesse mais campanhas do
      -- que barras.
      (SELECT coalesce(json_agg(pl ORDER BY pl.total DESC), '[]'::json) FROM (
        SELECT ${PLATAFORMA_SQL("f", "r", "o")} AS plataforma, count(*) AS total
        FROM filtered f
        LEFT JOIN "TicketReferrals" r ON r."ticketId" = f."id"
        LEFT JOIN "TicketOrigins"  o ON o."ticketId" = f."id"
        WHERE ${TEM_ORIGEM_SQL("f", "r", "o")}
        GROUP BY 1
      ) pl) AS "originByPlatform",
      (SELECT coalesce(json_agg(a ORDER BY a.total DESC), '[]'::json) FROM (
        -- Uma barra por CAMPANHA, de qualquer plataforma.
        --
        -- Agrupa pelo id quando é Meta (o "sourceId" é o que identifica o
        -- anúncio sem ambiguidade) e pelo rótulo quando é marcador — lá o
        -- agrupador É o nome da campanha, que é justamente o que a pessoa
        -- escolheu na tela de Origem dos leads para juntar as variações.
        SELECT ${PLATAFORMA_SQL("f", "r", "o")} AS plataforma,
               ${ROTULO_SQL("f", "r", "o")} AS titulo,
               ${ANUNCIO_ID_SQL("f", "r", "o")} AS id,
               count(*) AS total
        FROM filtered f
        LEFT JOIN "TicketReferrals" r ON r."ticketId" = f."id"
        LEFT JOIN "TicketOrigins"  o ON o."ticketId" = f."id"
        WHERE ${TEM_ORIGEM_SQL("f", "r", "o")}
        GROUP BY 1, 2, 3
      ) a) AS "byOrigin",
      -- A origem no TEMPO (20/10/2026): por dia, quem voltou por anúncio e o
      -- último lead de cada origem. Ver origemNoTempo.ts.
      ${origemPorDiaSelect()},
      ${voltaramSelect(whereSemData, isDate(params.dateFrom) ? params.dateFrom : undefined, isDate(params.dateTo) ? params.dateTo : undefined)},
      ${ultimoLeadSelect(Number(params.companyId))},
      -- O CRUZAMENTO: origem do lead x desfecho do atendimento. É ele que
      -- responde "em qual anúncio vale a pena pôr mais dinheiro" — volume
      -- sozinho não responde, e o motivo sozinho não sabe de onde veio.
${fechamentoSelect(Number(params.companyId))};
  `;

  const row: any = await sequelize.query(query, {
    type: QueryTypes.SELECT,
    plain: true
  });

  return {
    summary: {
      total: toNumber(row?.total),
      // `null` quando não há período escolhido, e a tela mostra travessão: um
      // zero ali afirmaria que ninguém conversou, quando a pergunta "no
      // período" nem chegou a ser feita.
      withActivity:
        row?.withActivity === null || row?.withActivity === undefined
          ? null
          : toNumber(row?.withActivity?.total),
      // Dos que tiveram conversa no período, quantos já existiam antes dele.
      activityFromBefore:
        row?.withActivity?.deAntes === null ||
        row?.withActivity?.deAntes === undefined
          ? null
          : toNumber(row?.withActivity?.deAntes),
      // Dos que vinham de antes, quantos fecharam DENTRO do período.
      activityFromBeforeWon:
        row?.withActivity?.deAntesFecharam === null ||
        row?.withActivity?.deAntesFecharam === undefined
          ? null
          : toNumber(row?.withActivity?.deAntesFecharam),
      open: toNumber(row?.open),
      pending: toNumber(row?.pending),
      closed: toNumber(row?.closed),
      contacts: toNumber(row?.contacts),
      aiHandled: toNumber(row?.aiHandled),
      humanHandled: toNumber(row?.humanHandled),
      fromAds: toNumber(row?.fromAds),
      withOrigin: toNumber(row?.withOrigin),
      originByPlatform: (row?.originByPlatform || []).map((p: any) => ({
        platform: p.plataforma,
        total: toNumber(p.total)
      })),
      // Clientes antigos que voltaram pela origem no período (não entram no
      // total acima, que corta por abertura) e o último lead de cada origem.
      returningByPlatform: resumirVoltaram(row?.returningByPlatform),
      lastLeadByPlatform: resumirUltimoLead(row?.lastLeadByPlatform),
      closedWithReason: toNumber(row?.closedWithReason),
      // Vendas, valor e ticket médio pela data da VENDA; a taxa de conversão
      // sobre os atendimentos abertos no período (ver vendas.ts, 2026-11-20).
      sales: resumirVendas(row, toNumber(row?.total)),
      // O cruzamento origem x desfecho, por plataforma, com a taxa já pronta.
      originOutcome: resumirFechamento(row?.originOutcome),
      originOutcomeTotal: resumirFechamentoTotal(row?.originOutcomeTotal),
      // Quantos motivos a empresa marcou como ganho ou perda. Zero aqui não é
      // "ninguém fecha venda": é "ninguém disse qual motivo é venda", e sem
      // esse número a tela mostraria 0% para quem só não classificou ainda.
      classifiedReasons: toNumber(row?.motivosClassificados),
      scheduled: toNumber(row?.scheduled),
      // A taxa é calculada aqui e não na tela: ela aparece no cartão, no
      // gráfico e na dica, e três contas separadas divergiriam no
      // arredondamento — "8,0%" no cartão e "7,9%" na barra, sem nada
      // explicando a diferença.
      scheduledRate: taxaDeAgendamento(
        toNumber(row?.scheduled),
        toNumber(row?.total)
      ),
      // A partir de quando o dado existe. Vai colada ao número na tela, como a
      // cobertura do gráfico de motivos: antes disto o valor é zero por
      // ausência de coleta, não por ausência de agendamento.
      scheduledSince: INICIO_DA_METRICA,
      // Régua por evento: { total, byAgent (campo), byTeam (só coluna), aiOnly }.
      scheduledInPeriod: resumirAgendamentoNoPeriodo(row?.scheduledInPeriod),
      // Agendaram no período ÷ conversaram no período (withActivity).
      scheduledRateActive: taxaPorAtividade(
        resumirAgendamentoNoPeriodo(row?.scheduledInPeriod),
        row?.withActivity === null || row?.withActivity === undefined ? null : toNumber(row?.withActivity?.total)
      ),
      scheduledRateActiveChange: null as number | null,
      // Finalizados no período por resultado do motivo + taxa de fechamento geral.
      closeOutcome: resumirFechamentoNoPeriodo(row?.closeOutcome),
      // Funil de coorte: chegaram → agendaram → fecharam, sobre o mesmo grupo.
      funnel: resumirFunil(row?.funnel),
      // Colunas do Kanban por papel (configuração): a tela avisa quando falta.
      kanbanRoles: {
        closed: toNumber(row?.kanbanRoles?.closed),
        scheduled: toNumber(row?.kanbanRoles?.scheduled),
        noShow: toNumber(row?.kanbanRoles?.noShow),
        lost: toNumber(row?.kanbanRoles?.lost)
      },
      // A cobertura do relatório por produto e marca: quantos dos agendados
      // têm cada campo. Sem ela a maior linha se lê como "o que mais agenda",
      // quando pode ser só o pedaço que o agente conseguiu extrair.
      scheduledWithProduct: toNumber(row?.scheduledWithProduct),
      scheduledWithBrand: toNumber(row?.scheduledWithBrand),
      // Espera na coluna Suporte. `toMinutes` guarda duas casas: a mediana da
      // Heisentech é 2,3 min, e arredondar para inteiro transformaria o melhor
      // resultado da operação em "2m".
      supportWaitMedian: toMinutes(row?.supportWaitMedian),
      supportWaitSample: toNumber(row?.supportWaitSample),
      supportWaiting: toNumber(row?.supportWaiting),
      // Em HORAS: o pior caso medido é 702h (29 dias), e em minutos isso seria
      // um número que ninguém lê.
      supportWaitingMedianHours: toMinutes(row?.supportWaitingMedian),
      supportWaitingWorstHours: toMinutes(row?.supportWaitingWorst),
      supportSince: INICIO_DA_ESPERA,
      // Preenchidos logo depois, pelo `compararComPeriodoAnterior`. Declarados
      // aqui para o formato do resumo ser um só e visível num lugar — quem lê
      // esta função não deveria precisar caçar o resto da forma noutro trecho.
      previous: null as {
        from: string;
        to: string;
        tickets: number;
        scheduled: number;
        rate: number | null;
        reliable: boolean;
        withActivity: number | null;
        scheduledInPeriod: number | null;
        activeRate: number | null;
        /** O mesmo funil de coorte, sobre quem chegou no período anterior. */
        funnel: FunilDoPeriodo | null;
      } | null,
      /** Variação da taxa em PONTOS percentuais contra o período anterior. */
      scheduledRateChange: null as number | null,
      /**
       * Variações do funil em p.p. contra a coorte anterior (09/10/2026). Só
       * com `previous.reliable`. ATENÇÃO na leitura: a coorte anterior teve
       * mais tempo para fechar — a atual ainda está em maturação.
       */
      funnelChange: null as {
        scheduledRate: number | null;
        wonRate: number | null;
        wonOfScheduledRate: number | null;
        noShowRate: number | null;
        lostRate: number | null;
        walkInRate: number | null;
        buyIntentRate: number | null;
        qualifiedScheduledRate: number | null;
        qualifiedWonRate: number | null;
      } | null,
      // Atendimentos por onde a equipe respondeu.
      answerChannel: resumirCanais(row?.answerChannel),
      // As mesmas respostas contadas por mensagem, com a fatia sem autoria à
      // vista: ela é o denominador honesto do percentual da tela.
      messagesByOrigin: {
        phone: toNumber(row?.msgPhone),
        crm: toNumber(row?.msgCrm),
        ai: toNumber(row?.msgAi),
        system: toNumber(row?.msgSystem),
        unknown: toNumber(row?.msgUnknown),
        imported: toNumber(row?.msgImported)
      },
      ...parseMessageTimes(row)
    },
    charts: {
      dailyOrigin: resumirOrigemPorDia(row?.dailyOrigin),
      daily: (row?.daily || []).map((d: any) => ({
        date: d.dia,
        ai: toNumber(d.ia),
        human: toNumber(d.humano)
      })),
      dailyResponse: (row?.dailyResponse || []).map((d: any) => ({
        date: d.dia,
        median: toMinutes(d.mediana),
        sample: toNumber(d.amostra)
      })),
      dailyChannel: (row?.dailyChannel || []).map((d: any) => ({
        date: d.dia,
        phone: toNumber(d.celular),
        crm: toNumber(d.crm),
        ai: toNumber(d.ia)
      })),
      byAgent: (row?.byAgent || []).map((a: any) => ({
        id: a.id,
        name: a.name,
        replies: toNumber(a.respostas),
        tickets: toNumber(a.atendimentos)
      })),
      byTag: (row?.byTag || []).map((t: any) => ({
        id: t.id,
        name: t.name,
        color: t.color,
        total: toNumber(t.total)
      })),
      byOrigin: (row?.byOrigin || []).map((a: any) => ({
        id: a.id,
        platform: a.plataforma,
        title: a.titulo,
        total: toNumber(a.total)
      })),
      monthlyScheduled: (row?.monthlyScheduled || []).map((m: any) => ({
        month: m.mes,
        tickets: toNumber(m.atendimentos),
        scheduled: toNumber(m.agendaram),
        rate: taxaDeAgendamento(toNumber(m.agendaram), toNumber(m.atendimentos))
      })),
      scheduledByEquipment: resumirEquipamentos(row?.scheduledByEquipment),
      byCloseReason: (row?.byCloseReason || []).map((m: any) => ({
        id: m.id,
        name: m.nome,
        total: toNumber(m.total)
      })),
      // Por que o lead de cada canal não fechou.
      originCloseReason: resumirMotivosPorOrigem(row?.originCloseReason),
      // A mesma conta descendo ao anúncio.
      campaignOutcome: resumirCampanhas(row?.campaignOutcome),
      // A mesma conta por página do site (só origens pelo clique da landing).
      pageOutcome: resumirPaginas(row?.pageOutcome),
      originsWithoutPage: toNumber(row?.semPagina)
    }
  };
};

/**
 * Quantos atendimentos e quantos agendamentos no período ANTERIOR, de mesma
 * duração. É a comparação "de um mês para o outro" que a tela mostra no cartão.
 *
 * Reusa o `buildWhere` com as datas trocadas, e não uma consulta própria: os
 * outros filtros da tela (fila, atendente, conexão, etiqueta, origem) precisam
 * valer nos dois lados, senão a comparação seria entre recortes diferentes e a
 * variação não significaria nada.
 *
 * Sem período escolhido não há o que comparar — devolve `null`, e o cartão
 * simplesmente não mostra variação. Inventar "o mês passado" quando a pessoa
 * não filtrou nada faria a tela comparar um recorte que ela não pediu.
 */
const compararComPeriodoAnterior = async (
  params: TicketsReportRequest
): Promise<{
  from: string;
  to: string;
  tickets: number;
  scheduled: number;
  rate: number | null;
  /** false = o período anterior é anterior ao início da coleta. */
  reliable: boolean;
  /** régua por evento no período anterior (07/10/2026) */
  withActivity: number | null;
  scheduledInPeriod: number | null;
  activeRate: number | null;
  funnel: FunilDoPeriodo | null;
} | null> => {
  if (!isDate(params.dateFrom) || !isDate(params.dateTo)) return null;

  const { de, ate } = periodoAnterior(
    params.dateFrom as string,
    params.dateTo as string
  );
  const where = buildWhere({ ...params, dateFrom: de, dateTo: ate });
  const whereSemData = buildWhere({ ...params, dateFrom: undefined, dateTo: undefined });
  const prev = { ...params, dateFrom: de, dateTo: ate };

  // Mesma CTE do cartão, e não a expressão correlacionada.
  //
  // `count(*) FILTER (WHERE <EXISTS>)` não vira semi-join: o Postgres executa
  // as duas subconsultas POR LINHA. Medido na IBTECH, esta consulta sozinha
  // custava **969 ms** — a mesma armadilha do gráfico mensal, aqui de novo.
  const row: any = await sequelize.query(
    `WITH filtered AS (
       SELECT "Ticket"."id", "Ticket"."createdAt",
              "Ticket"."closeReasonId", "Ticket"."closeReason", "Ticket"."pipelineId"
         FROM "Tickets" AS "Ticket"
        WHERE ${where}
     ),
     ${agendamentoCte("filtered")},
     ${enviosCte("filtered", Number(params.companyId))},
     ${funilCte("filtered", Number(params.companyId), de, ate)}
     SELECT (SELECT count(*) FROM filtered) AS total,
            (SELECT count(*) FROM agend WHERE "agendou") AS agendaram,
            ${funilSelect()},
            ${movimentoSelect(prev, whereSemData)},
            ${agendamentoNoPeriodoSelect(Number(params.companyId), whereSemData, de, ate)}`,
    { type: QueryTypes.SELECT, plain: true }
  );

  const tickets = toNumber(row?.total);
  const scheduled = toNumber(row?.agendaram);
  const withActivity = row?.withActivity === null || row?.withActivity === undefined ? null : toNumber(row?.withActivity?.total);
  const noPeriodo = resumirAgendamentoNoPeriodo(row?.scheduledInPeriod);

  return {
    from: de,
    to: ate,
    tickets,
    scheduled,
    rate: taxaDeAgendamento(scheduled, tickets),
    reliable: comparacaoEhConfiavel(de),
    withActivity,
    scheduledInPeriod: noPeriodo ? noPeriodo.total : null,
    activeRate: taxaPorAtividade(noPeriodo, withActivity),
    funnel: resumirFunil(row?.funnel)
  };
};

/**
 * Minutos de espera no Suporte, para a coluna da tabela.
 *
 * Sem carimbo de entrada devolve `null` — o card nunca passou pela coluna, e
 * "0 min de espera" afirmaria uma fila que não existiu. Sem resposta ainda,
 * conta até agora: é justamente o número que interessa em quem está parado.
 */
const esperaEmMinutos = (extra: any): number | null => {
  if (!extra?.entrada_suporte) return null;
  const entrada = new Date(extra.entrada_suporte).getTime();
  const fim = extra.resposta_suporte
    ? new Date(extra.resposta_suporte).getTime()
    : Date.now();
  return toMinutes((fim - entrada) / (1000 * 60));
};

/**
 * O RESUMO do relatório, sem a lista de atendimentos.
 *
 * Extraído do serviço logo abaixo porque a API externa
 * (`GET /api/reports/summary`) precisa exatamente destes números e de mais
 * nada: a lista custa três consultas a mais (as linhas, os tempos por linha e
 * os extras por linha) para produzir um payload que quem só quer o total não
 * vai ler.
 *
 * **Não é uma segunda conta.** A tela e a API chamam esta função, então o
 * cartão do painel e o número que o agente de IA repete ao cliente saem do
 * mesmo SQL — dois caminhos divergiriam, e a divergência apareceria como "o
 * painel diz 1.295 e o robô diz 1.301", sem nada explicando qual está certo.
 */
export const resumoDoRelatorio = async (params: TicketsReportRequest) => {
  // A comparação com o período anterior sai numa consulta própria, e não como
  // mais uma coluna dos agregados: ela precisa do MESMO `where` com outras
  // datas, e enfiá-la na consulta principal exigiria montar o filtro duas
  // vezes dentro do mesmo SQL. As duas são independentes e saem EM PARALELO
  // (em série somavam: 0,6 s + 0,3 s na IBTECH, medido em 2026-10-21).
  const [{ summary, charts }, previous] = await Promise.all([
    aggregate(params),
    compararComPeriodoAnterior(params)
  ]);
  summary.previous = previous;
  // A variação só sai quando o período anterior INTEIRO teve coleta. Com o
  // mês anterior pela metade, o número existe mas mente — ver
  // `comparacaoEhConfiavel`.
  summary.scheduledRateChange =
    previous && previous.reliable
      ? variacaoEmPontos(summary.scheduledRate, previous.rate)
      : null;
  summary.scheduledRateActiveChange =
    previous && previous.reliable && previous.activeRate !== null
      ? variacaoEmPontos(summary.scheduledRateActive, previous.activeRate)
      : null;
  const fa = summary.funnel;
  const fp = previous && previous.reliable ? previous.funnel : null;
  summary.funnelChange =
    fa && fp && fp.arrived
      ? {
          scheduledRate: variacaoEmPontos(fa.scheduledRate, fp.scheduledRate),
          wonRate: variacaoEmPontos(fa.wonRate, fp.wonRate),
          wonOfScheduledRate: variacaoEmPontos(fa.wonOfScheduledRate, fp.wonOfScheduledRate),
          noShowRate: variacaoEmPontos(fa.noShowRate, fp.noShowRate),
          lostRate: variacaoEmPontos(fa.lostRate, fp.lostRate),
          walkInRate: variacaoEmPontos(fa.walkInRate, fp.walkInRate),
          buyIntentRate: variacaoEmPontos(fa.buyIntentRate, fp.buyIntentRate),
          // só compara quando o período anterior também tinha lead etiquetado (a etiqueta nasceu em 28/10/2026)
          qualifiedScheduledRate: fp.qualified ? variacaoEmPontos(fa.qualifiedScheduledRate, fp.qualifiedScheduledRate) : null,
          qualifiedWonRate: fp.qualified ? variacaoEmPontos(fa.qualifiedWonRate, fp.qualifiedWonRate) : null
        }
      : null;

  return { summary, charts };
};

const TicketsReportService = async (
  params: TicketsReportRequest
): Promise<TicketsReportResponse> => {
  const where = buildWhere(params);
  const pageNumber = Math.max(1, Number(params.pageNumber) || 1);
  const porPagina = tamanhoDaPagina(params.pageSize);
  const offset = porPagina * (pageNumber - 1);

  /*
   * SÓ A PRIMEIRA PÁGINA paga o resumo e os gráficos.
   *
   * Eles descrevem o PERÍODO inteiro, não a página: virar a página não muda
   * um número deles. E eles são a parte cara — medido na produção em
   * 2026-09-04, na IBTECH em agosto (1.940 atendimentos), a resposta levava
   * **2,4 s em qualquer página**. Com rolagem infinita isso passava
   * despercebido, porque a pessoa rola; com páginas ela clica e espera.
   *
   * A partir da segunda, sobra o `count` — que a paginação precisa para
   * saber onde está — e ele sai de uma contagem simples sobre o MESMO
   * `where`, a mesma cláusula que o `findAll` logo abaixo usa. Duas réguas
   * de contagem divergiriam, e o rodapé diria "de 1.940" numa lista de
   * outro tamanho.
   */
  const primeiraPagina = pageNumber === 1;

  const { summary, charts } = primeiraPagina
    ? await resumoDoRelatorio(params)
    : { summary: null, charts: null };

  const total = primeiraPagina
    ? (summary as any).total
    : await Ticket.count({ where: literal(where) as any });

  const tickets = await Ticket.findAll({
    where: literal(where) as any,
    // As chaves estrangeiras entram na lista de propósito: com `limit` mais o
    // include de etiquetas (belongsToMany), o Sequelize pagina numa subconsulta
    // e junta por fora. O que não estiver selecionado aqui some da subconsulta
    // e o JOIN quebra com "column Ticket.contactId does not exist".
    attributes: [
      "id",
      "status",
      "createdAt",
      "contactId",
      "queueId",
      "userId",
      "whatsappId",
      "closeReason",
      "closeNote"
    ],
    include: [
      {
        model: Contact,
        as: "contact",
        attributes: ["id", "name", "number"]
      },
      { model: Queue, as: "queue", attributes: ["id", "name", "color"] },
      { model: User, as: "user", attributes: ["id", "name"] },
      {
        model: Tag,
        as: "tags",
        attributes: ["id", "name", "color"],
        through: { attributes: [] }
      },
      {
        model: Whatsapp,
        as: "whatsapp",
        attributes: ["id", "name", "channel"]
      }
    ],
    order: [["createdAt", "DESC"]],
    limit: porPagina,
    offset
  });

  // Mesma régua da coluna "1ª resposta" do resumo, só que por linha — e, na
  // mesma consulta, por onde a resposta saiu.
  //
  // A classificação usa a MESMA expressão do resumo (`CLASSE_SQL`) sobre a
  // MESMA guarda (`GUARDA_DE_ENVIO`, via `enviosCte`): o cartão dizer "1.651
  // pelo celular" e a linha dizer "Misto" seria a contradição mais cara que
  // esta tela poderia produzir.
  //
  // `NOT m."importedHistory"` também nos dois `min()`: sem ele a conversa que
  // veio do CRM antigo é anexada ao atendimento real e vence os dois, e a
  // coluna "1ª resposta" passa a medir uma conversa de meses atrás — que é
  // exatamente o que `messageTimes` já evita no cartão. A coluna estava sem a
  // guarda e por isso divergia do resumo nas empresas com histórico importado.
  const envio = GUARDA_DE_ENVIO("m", "t");
  const ticketIds = tickets.map(ticket => ticket.id);
  const times: any[] = ticketIds.length
    ? await sequelize.query(
        `SELECT e.*,
                ${CLASSE_SQL(
                  "e.celular",
                  "e.crm",
                  "e.ia",
                  "e.sem_autoria",
                  "e.fora"
                )} AS via
         FROM (
           SELECT m."ticketId",
                  -- m.createdAt >= t.createdAt: a mesma guarda do cartão (messageTimes). O
                  -- histórico da Coexistência não marca importedHistory, e sem a
                  -- data a linha media uma conversa de meses antes do ticket.
                  min(m."createdAt") FILTER (WHERE NOT m."fromMe" AND NOT m."importedHistory" AND m."createdAt" >= t."createdAt") AS first_in,
                  min(m."createdAt") FILTER (WHERE m."fromMe" AND NOT m."importedHistory" AND m."createdAt" >= t."createdAt")     AS first_out,
                  max(m."createdAt") AS last_at,
                  count(*) FILTER (WHERE ${envio} AND m."origin" = 'phone') AS celular,
                  count(*) FILTER (WHERE ${envio} AND m."origin" = 'user')  AS crm,
                  count(*) FILTER (WHERE ${envio} AND m."origin" = 'ai')    AS ia,
                  count(*) FILTER (WHERE ${envio} AND m."origin" IS NULL)   AS sem_autoria,
                  count(*) FILTER (WHERE m."fromMe" AND NOT (${envio}))     AS fora
           FROM "Messages" m
           JOIN "Tickets" t ON t."id" = m."ticketId"
           WHERE m."ticketId" IN (${ticketIds.join(",")})
             AND m."companyId" = ${Number(params.companyId)}
           GROUP BY m."ticketId"
         ) e`,
        { type: QueryTypes.SELECT }
      )
    : [];

  // Por linha: virou agendamento, e há quanto tempo espera no Suporte.
  //
  // Consulta à parte e não um `literal` nos `attributes`: com `limit` mais o
  // include de etiquetas o Sequelize pagina numa subconsulta, e uma expressão
  // extra ali é justamente o que já quebrou esta consulta antes ("column
  // Ticket.contactId does not exist"). São 30 ids por página, então custa nada.
  //
  // As expressões são as MESMAS dos cartões: a linha dizer "esperando há 3h" e
  // o cartão contar outra coisa seria a contradição mais cara desta tela.
  const extras = new Map();
  if (ticketIds.length) {
    const linhas = await sequelize.query(
      `SELECT "Ticket"."id",
              ${AGENDOU_SQL("Ticket")} AS agendou,
              ${ENTRADA_NO_SUPORTE("Ticket")} AS entrada_suporte,
              ${PRIMEIRA_RESPOSTA_HUMANA("Ticket")} AS resposta_suporte,
              ${PARADO_NO_SUPORTE("Ticket")} AS parado
         FROM "Tickets" AS "Ticket"
        WHERE "Ticket"."id" IN (${ticketIds.join(",")})`,
      { type: QueryTypes.SELECT }
    );
    linhas.forEach((l: any) => extras.set(Number(l.id), l));
  }

  // Por linha: de onde o lead veio e como terminou — as colunas que deixam
  // alguém filtrar por campanha e conferir, linha a linha, quem fechou. Mesmas
  // expressões do cruzamento origem x desfecho; ver `origemPorTicketSql`.
  const origens = new Map<number, any>();
  if (ticketIds.length) {
    const linhas = await sequelize.query(origemPorTicketSql(ticketIds), {
      type: QueryTypes.SELECT
    });
    linhas.forEach((l: any) => origens.set(Number(l.id), l));
  }

  // Por linha: produto, marca e modelo do card — as MESMAS expressões da
  // tabela "Agendamentos por produto e marca".
  const equipamentos = new Map<number, any>();
  if (ticketIds.length) {
    const linhas = await sequelize.query(equipamentoPorTicketSql(ticketIds), {
      type: QueryTypes.SELECT
    });
    linhas.forEach((l: any) => equipamentos.set(Number(l.id), l));
  }

  const timeByTicket = new Map<number, any>();
  times.forEach(time => timeByTicket.set(Number(time.ticketId), time));

  const rows: TicketsReportRow[] = tickets.map(ticket => {
    const time = timeByTicket.get(ticket.id);
    const firstIn = time?.first_in ? new Date(time.first_in) : null;
    const firstOut = time?.first_out ? new Date(time.first_out) : null;
    const responded = firstIn && firstOut && firstOut > firstIn;

    return {
      id: ticket.id,
      status: ticket.status,
      createdAt: ticket.createdAt,
      contactName: ticket.contact?.name || "",
      contactNumber: ticket.contact?.number || "",
      whatsappName: ticket.whatsapp?.name || null,
      channel: ticket.whatsapp?.channel || null,
      queueName: ticket.queue?.name || null,
      queueColor: ticket.queue?.color || null,
      userName: ticket.user?.name || null,
      closeReason: ticket.closeReason || null,
      closeNote: ticket.closeNote || null,
      outcome: origens.get(ticket.id)?.resultado || null,
      // Plataforma nula = o lead não veio de origem conhecida. Não é "outra
      // origem": é ausência, e a tela desenha travessão.
      origin: origens.get(ticket.id)?.plataforma
        ? {
            platform: origens.get(ticket.id).plataforma,
            campaign: origens.get(ticket.id).campanha || null
          }
        : null,
      // Sem linha em `times` (atendimento sem mensagem nenhuma) é 'none', o
      // mesmo que o resumo conta — e não um vazio que a tela teria de adivinhar.
      answeredVia: (time?.via as ClasseDeAtendimento) || "none",
      scheduled: Boolean(extras.get(ticket.id)?.agendou),
      equipment: equipamentos.has(ticket.id)
        ? {
            product: equipamentos.get(ticket.id).produto || null,
            brand: equipamentos.get(ticket.id).marca || null,
            model: equipamentos.get(ticket.id).modelo || null
          }
        : null,
      // Minutos entre entrar no Suporte e a 1ª resposta de gente. Ainda sem
      // resposta, conta até AGORA — é o tempo que o lead está esperando.
      // `null` quando o card nunca passou pela coluna: não é zero de espera,
      // é ausência de fila.
      supportWait: esperaEmMinutos(extras.get(ticket.id)),
      supportWaiting: Boolean(extras.get(ticket.id)?.parado),
      firstResponse: responded
        ? toMinutes((firstOut.getTime() - firstIn.getTime()) / (1000 * 60))
        : null,
      lastMessageAt: time?.last_at ? new Date(time.last_at) : null,
      tags: (ticket.tags || []).map(tag => ({
        id: tag.id,
        name: tag.name,
        color: tag.color
      }))
    };
  });

  return {
    tickets: rows,
    count: total,
    hasMore: total > offset + rows.length,
    /*
     * O tamanho que VALEU, não o que foi pedido.
     *
     * A tela desenha o seletor com este número: pedindo 999999 e recebendo
     * 100, anunciar "999999 por página" seria mentir sobre o que está na
     * tela. Mesma decisão da paginação do Estoque.
     */
    pageSize: porPagina,
    /*
     * NULOS a partir da segunda página, e a tela PRESERVA os que já tem.
     * Mandar os antigos daqui seria inventar: o serviço não os calculou.
     */
    summary,
    charts
  };
};

export default TicketsReportService;
