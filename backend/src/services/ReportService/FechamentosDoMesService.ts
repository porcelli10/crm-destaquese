import { QueryTypes } from "sequelize";
import sequelize from "../../database";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import { colunasDeFechamentoSql } from "./vendasPorFechamento";
import { CHAVE_TIPO_DO_VALOR, TipoDoValor, ehTipoDoValor } from "../../helpers/tipoDoValor";

/*
 * Fechamentos do MÊS: quem entrou numa coluna de fechamento, quando, e com
 * que valor (2026-10-26).
 *
 * ## Por que o relatório de vendas não respondia isto
 *
 * A régua de `vendasPorFechamento` conta a venda enquanto o card ESTÁ na
 * coluna de fechamento (`TicketTags`). Na Destaque-se o card fechado em
 * "Fechado" (funil Aquisição) é levado em seguida para o funil de clientes
 * ativos — e no instante em que sai da coluna, a venda some do relatório e a
 * data de fechamento (`min(TicketTags.createdAt)`) vai junto. Medido em
 * 2026-10-26: dos 13 cards que entraram em "Fechado" em outubro, **1** ainda
 * estava lá; os outros estavam em "Ativo", "Inadimplente", "Implantação"…
 *
 * A data que não se perde é a da linha do tempo: `TicketEvents` de tipo
 * `column_changed` com `toTagId` numa coluna de fechamento, que fica gravada
 * mesmo depois de o card andar. É dela que este relatório conta.
 *
 * ## O que é "um fechamento"
 *
 * A PRIMEIRA entrada do card numa coluna de fechamento de cada FUNIL. Primeira
 * porque o card sai e volta (restaurado do Suporte, arrastado por engano, um
 * ajuste) e isso não é vender de novo. Por funil porque o mesmo cliente pode
 * fechar na Aquisição e, meses depois, na Recuperação — são dois negócios, e é
 * assim que a Destaque-se separa aquisição, expansão e recuperação.
 *
 * As entradas vêm de duas fontes, e a mais antiga vence: os eventos (desde o
 * deploy da linha do tempo, 2026-08-21) e o vínculo atual em `TicketTags`
 * (cobre o card que entrou antes de existir evento e ainda está lá).
 *
 * O valor é o do CARD HOJE — é o que a pessoa corrige quando erra, e a
 * correção tem de valer no mês do fechamento. O tipo (mensalidade × único)
 * idem. Exceção: `payload.value` no evento de entrada FIXA o valor daquele
 * fechamento (26/10/2026, caso Lídia: expansão de R$ 580 num card cujo valor o
 * sync da carteira iguala ao total das assinaturas, R$ 2.578). Fechamento com valor zero NÃO é descartado: ele aparece marcado, porque
 * "sem valor" é dado faltando, não venda de R$ 0 — e é exatamente o que o
 * Financeiro precisa ver para cobrar o preenchimento.
 */

export interface FechamentoDoMes {
  ticketId: number;
  uuid: string | null;
  contactId: number | null;
  nome: string | null;
  numero: string | null;
  /** o funil da coluna de fechamento em que o card entrou */
  pipeline: { id: number | null; name: string | null };
  /** a coluna de fechamento em que entrou */
  coluna: { id: number; name: string | null };
  /** a PRIMEIRA entrada nessa coluna, ISO */
  fechouEm: string;
  /** o dia civil do Brasil, AAAA-MM-DD */
  dia: string;
  value: number;
  /** o valor veio fixado no registro do fechamento (não do card) */
  valorFixado: boolean;
  /**
   * Venda nova no mesmo card (o cliente voltou): a data é a desta venda, o
   * valor é só o dela, e a coluna é a do primeiro fechamento do card.
   */
  novaVenda: boolean;
  valueKind: TipoDoValor | null;
  saleChannel: string | null;
  /** quem moveu o card para a coluna, se foi uma pessoa */
  vendedor: { id: number; name: string | null } | null;
  /** onde o card está HOJE (coluna do Kanban), ou nulo se saiu do quadro */
  colunaAtual: { id: number; name: string | null; pipelineId: number | null } | null;
}

export interface TotalDeFechamentos {
  fechamentos: number;
  /** soma de `value` */
  valor: number;
  /** soma de `value` onde o tipo é mensalidade */
  mensal: number;
  /** soma de `value` onde o tipo é pagamento único */
  unico: number;
  /** fechamentos com valor zero */
  semValor: number;
  /** fechamentos com valor e sem tipo (só faz sentido com o tipo ligado) */
  semTipo: number;
}

export interface FechamentosPorFunil extends TotalDeFechamentos {
  pipeline: { id: number | null; name: string | null };
}

export interface RelatorioDeFechamentos {
  mes: string;
  /** `Settings.salesValueKind = enabled` — a tela e o Financeiro decidem o que mostrar */
  tipoDoValorLigado: boolean;
  colunaDeFechamentoConfigurada: boolean;
  total: TotalDeFechamentos;
  porFunil: FechamentosPorFunil[];
  fechamentos: FechamentoDoMes[];
}

export const MES_VALIDO = /^\d{4}-(0[1-9]|1[0-2])$/;

/** O mês seguinte, "AAAA-MM". */
export const mesSeguinte = (mes: string): string => {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(a, m, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

/** As colunas de fechamento e toda entrada registrada nelas. */
const entradasCtes = `
  fechamento AS (${colunasDeFechamentoSql}),
  -- toda entrada registrada numa coluna de fechamento: a linha do tempo e o
  -- vínculo atual (o card que entrou antes de 2026-08-21 e ainda está lá)
  entradas AS (
    SELECT e."ticketId",
           CAST(e."payload"->>'toTagId' AS integer) AS "tagId",
           e."createdAt",
           -- valor FIXADO no registro do fechamento (ajustes e vendas de
           -- expansão): vence o valor do card, que o sync da carteira
           -- reescreve com o total das assinaturas
           CASE WHEN e."payload"->>'value' ~ '^[0-9]+([.][0-9]+)?$'
                THEN CAST(e."payload"->>'value' AS numeric) END AS "valorFixado"
      FROM "TicketEvents" e
     WHERE e."companyId" = :companyId
       AND e."type" = 'column_changed'
       AND e."payload"->>'toTagId' IN (SELECT CAST(fc."id" AS text) FROM fechamento fc)
    UNION ALL
    SELECT tt."ticketId", tt."tagId", tt."createdAt", CAST(NULL AS numeric)
      FROM "TicketTags" tt
     WHERE tt."tagId" IN (SELECT fc."id" FROM fechamento fc)
  )`;

/**
 * A consulta. `:companyId`, `:inicio` e `:fim` (instantes, meia-noite de
 * Brasília). `CAST(... AS text)` e não `::text` — o `::` esbarra no `:nome`
 * das replacements do Sequelize.
 */
export const fechamentosSql = `
  WITH ${entradasCtes},
  -- a PRIMEIRA entrada de cada card em cada FUNIL
  primeiras AS (
    SELECT en."ticketId",
           tg."pipelineId",
           min(en."createdAt") AS "fechouEm"
      FROM entradas en
      JOIN "Tags" tg ON tg."id" = en."tagId"
     GROUP BY en."ticketId", tg."pipelineId"
  ),
  -- a coluna daquela primeira entrada (o funil pode ter mais de uma)
  do_mes AS (
    SELECT p."ticketId", p."pipelineId", p."fechouEm",
           (SELECT en."tagId" FROM entradas en
             JOIN "Tags" tg ON tg."id" = en."tagId"
            WHERE en."ticketId" = p."ticketId"
              AND tg."pipelineId" IS NOT DISTINCT FROM p."pipelineId"
            ORDER BY en."createdAt" ASC LIMIT 1) AS "tagId",
           (SELECT en."valorFixado" FROM entradas en
             JOIN "Tags" tg ON tg."id" = en."tagId"
            WHERE en."ticketId" = p."ticketId"
              AND tg."pipelineId" IS NOT DISTINCT FROM p."pipelineId"
            ORDER BY en."createdAt" ASC LIMIT 1) AS "valorFixado"
      FROM primeiras p
     WHERE p."fechouEm" >= :inicio AND p."fechouEm" < :fim
  ),
  atual AS (
    SELECT DISTINCT ON (tta."ticketId")
           tta."ticketId", ta."id", ta."name", ta."pipelineId"
      FROM "TicketTags" tta
      JOIN "Tags" ta ON ta."id" = tta."tagId" AND ta."kanban" = 1
     WHERE tta."ticketId" IN (SELECT d."ticketId" FROM do_mes d)
     ORDER BY tta."ticketId", tta."createdAt" DESC
  ),
  -- quem fechou: o evento mais recente COM autor para aquela coluna
  autor AS (
    SELECT DISTINCT ON (e."ticketId", e."payload"->>'toTagId')
           e."ticketId", CAST(e."payload"->>'toTagId' AS integer) AS "tagId", e."userId"
      FROM "TicketEvents" e
     WHERE e."companyId" = :companyId
       AND e."type" = 'column_changed'
       AND e."userId" IS NOT NULL
       AND e."ticketId" IN (SELECT d."ticketId" FROM do_mes d)
     ORDER BY e."ticketId", e."payload"->>'toTagId', e."createdAt" DESC
  )
  SELECT d."ticketId",
         t."uuid",
         t."contactId",
         c."name" AS "nome",
         c."number" AS "numero",
         d."pipelineId",
         pl."name" AS "pipelineName",
         d."tagId",
         tg."name" AS "tagName",
         d."fechouEm",
         to_char(d."fechouEm" AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS "dia",
         coalesce(d."valorFixado",
                  GREATEST(coalesce(t."value", 0) - coalesce(
                    (SELECT sum(GREATEST(h."value" - coalesce(h."previousValue", 0), 0))
                       FROM "TicketValueHistories" h
                      WHERE h."ticketId" = t."id" AND h."companyId" = :companyId
                        AND h."isAdditionalSale"), 0), 0)) AS "value",
         false AS "novaVenda",
         (d."valorFixado" IS NOT NULL) AS "valorFixado",
         t."valueKind",
         t."saleChannel",
         au."userId" AS "vendedorId",
         u."name" AS "vendedorNome",
         atu."id" AS "atualId",
         atu."name" AS "atualNome",
         atu."pipelineId" AS "atualPipelineId"
    FROM do_mes d
    JOIN "Tickets" t ON t."id" = d."ticketId" AND t."companyId" = :companyId
    LEFT JOIN "Contacts" c ON c."id" = t."contactId"
    LEFT JOIN "Tags" tg ON tg."id" = d."tagId"
    LEFT JOIN "Pipelines" pl ON pl."id" = d."pipelineId"
    LEFT JOIN autor au ON au."ticketId" = d."ticketId" AND au."tagId" = d."tagId"
    LEFT JOIN "Users" u ON u."id" = au."userId"
    LEFT JOIN atual atu ON atu."ticketId" = d."ticketId"
   ORDER BY d."fechouEm" ASC, d."ticketId" ASC`;

/**
 * Vendas NOVAS no mesmo card (2026-11-03): o cliente voltou e a venda foi
 * somada ao total do card. Cada uma entra no mês da data dela, com o funil e a
 * coluna da primeira entrada do card numa coluna de fechamento — o card tem de
 * ter fechado alguma vez, a mesma condição de um fechamento. O valor é só o
 * desta venda (`value - previousValue`); quem lançou é o vendedor.
 */
export const vendasNovasDoMesSql = `
  WITH ${entradasCtes},
  primeira AS (
    SELECT DISTINCT ON (en."ticketId") en."ticketId", en."tagId"
      FROM entradas en
     ORDER BY en."ticketId", en."createdAt" ASC
  ),
  atual AS (
    SELECT DISTINCT ON (tta."ticketId")
           tta."ticketId", ta."id", ta."name", ta."pipelineId"
      FROM "TicketTags" tta
      JOIN "Tags" ta ON ta."id" = tta."tagId" AND ta."kanban" = 1
     WHERE tta."ticketId" IN (SELECT hh."ticketId" FROM "TicketValueHistories" hh
                               WHERE hh."companyId" = :companyId AND hh."isAdditionalSale")
     ORDER BY tta."ticketId", tta."createdAt" DESC
  )
  SELECT h."ticketId",
         t."uuid",
         t."contactId",
         c."name" AS "nome",
         c."number" AS "numero",
         tg."pipelineId",
         pl."name" AS "pipelineName",
         pr."tagId",
         tg."name" AS "tagName",
         h."valueDate" AS "fechouEm",
         to_char(h."valueDate" AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS "dia",
         GREATEST(h."value" - coalesce(h."previousValue", 0), 0) AS "value",
         false AS "valorFixado",
         true AS "novaVenda",
         h."valueKind",
         t."saleChannel",
         h."userId" AS "vendedorId",
         u."name" AS "vendedorNome",
         atu."id" AS "atualId",
         atu."name" AS "atualNome",
         atu."pipelineId" AS "atualPipelineId"
    FROM "TicketValueHistories" h
    JOIN "Tickets" t ON t."id" = h."ticketId" AND t."companyId" = :companyId
    JOIN primeira pr ON pr."ticketId" = h."ticketId"
    LEFT JOIN "Tags" tg ON tg."id" = pr."tagId"
    LEFT JOIN "Pipelines" pl ON pl."id" = tg."pipelineId"
    LEFT JOIN "Contacts" c ON c."id" = t."contactId"
    LEFT JOIN "Users" u ON u."id" = h."userId"
    LEFT JOIN atual atu ON atu."ticketId" = h."ticketId"
   WHERE h."companyId" = :companyId
     AND h."isAdditionalSale"
     AND h."value" > coalesce(h."previousValue", 0)
     AND h."valueDate" >= :inicio AND h."valueDate" < :fim`;

const dinheiro = (v: unknown): number => Math.round((Number(v) || 0) * 100) / 100;

const inteiroOuNulo = (v: unknown): number | null =>
  v === null || v === undefined ? null : Number(v);

/** Transforma a linha do driver no fechamento tipado. */
export const linhaParaFechamento = (r: any): FechamentoDoMes => ({
  ticketId: Number(r.ticketId),
  uuid: r.uuid ?? null,
  contactId: inteiroOuNulo(r.contactId),
  nome: r.nome ?? null,
  numero: r.numero ?? null,
  pipeline: { id: inteiroOuNulo(r.pipelineId), name: r.pipelineName ?? null },
  coluna: { id: Number(r.tagId), name: r.tagName ?? null },
  fechouEm: new Date(r.fechouEm).toISOString(),
  dia: String(r.dia),
  value: dinheiro(r.value),
  valorFixado: r.valorFixado === true || r.valorFixado === "t",
  novaVenda: r.novaVenda === true || r.novaVenda === "t",
  valueKind: ehTipoDoValor(r.valueKind) ? r.valueKind : null,
  saleChannel: r.saleChannel ?? null,
  vendedor:
    inteiroOuNulo(r.vendedorId) === null
      ? null
      : { id: Number(r.vendedorId), name: r.vendedorNome ?? null },
  colunaAtual:
    inteiroOuNulo(r.atualId) === null
      ? null
      : {
          id: Number(r.atualId),
          name: r.atualNome ?? null,
          pipelineId: inteiroOuNulo(r.atualPipelineId)
        }
});

const totalVazio = (): TotalDeFechamentos => ({
  fechamentos: 0,
  valor: 0,
  mensal: 0,
  unico: 0,
  semValor: 0,
  semTipo: 0
});

const somar = (t: TotalDeFechamentos, f: FechamentoDoMes): void => {
  t.fechamentos += 1;
  t.valor = dinheiro(t.valor + f.value);
  if (f.value <= 0) t.semValor += 1;
  else if (f.valueKind === "monthly") t.mensal = dinheiro(t.mensal + f.value);
  else if (f.valueKind === "one_time") t.unico = dinheiro(t.unico + f.value);
  else t.semTipo += 1;
};

/**
 * Agrupa por funil e soma. Puro, para o teste: a consulta é conferida pela
 * forma do SQL, e as contas aqui.
 */
export const agruparFechamentos = (
  fechamentos: FechamentoDoMes[]
): { total: TotalDeFechamentos; porFunil: FechamentosPorFunil[] } => {
  const total = totalVazio();
  const funis = new Map<string, FechamentosPorFunil>();
  for (const f of fechamentos) {
    somar(total, f);
    const chave = String(f.pipeline.id ?? "sem-funil");
    let g = funis.get(chave);
    if (!g) {
      g = { pipeline: f.pipeline, ...totalVazio() };
      funis.set(chave, g);
    }
    somar(g, f);
  }
  return {
    total,
    porFunil: [...funis.values()].sort(
      (a, b) => b.valor - a.valor || b.fechamentos - a.fechamentos
    )
  };
};

interface Request {
  companyId: number;
  /** "AAAA-MM" */
  mes: string;
}

const FechamentosDoMesService = async ({
  companyId,
  mes
}: Request): Promise<RelatorioDeFechamentos> => {
  if (!MES_VALIDO.test(mes)) {
    throw new Error("Informe o mês no formato AAAA-MM.");
  }
  const inicio = `${mes}-01T00:00:00-03:00`;
  const fim = `${mesSeguinte(mes)}-01T00:00:00-03:00`;

  const [linhas, novas, colunas, ajuste] = await Promise.all([
    sequelize.query(fechamentosSql, {
      replacements: { companyId, inicio, fim },
      type: QueryTypes.SELECT
    }) as unknown as Promise<any[]>,
    sequelize.query(vendasNovasDoMesSql, {
      replacements: { companyId, inicio, fim },
      type: QueryTypes.SELECT
    }) as unknown as Promise<any[]>,
    sequelize.query(colunasDeFechamentoSql, {
      replacements: { companyId },
      type: QueryTypes.SELECT
    }) as unknown as Promise<any[]>,
    ListSettingsServiceOne({ companyId, key: CHAVE_TIPO_DO_VALOR })
  ]);

  const fechamentos = [...linhas, ...novas]
    .map(linhaParaFechamento)
    .sort((a, b) => a.fechouEm.localeCompare(b.fechouEm) || a.ticketId - b.ticketId);
  const { total, porFunil } = agruparFechamentos(fechamentos);

  return {
    mes,
    tipoDoValorLigado: ajuste?.value === "enabled",
    colunaDeFechamentoConfigurada: colunas.length > 0,
    total,
    porFunil,
    fechamentos
  };
};

export default FechamentosDoMesService;
