import { toNumber } from "./messageTimes";
import { EH_COLUNA_DE_FECHAMENTO } from "./fechamentoPorOrigem";
import { fechadasCteDaEmpresa } from "./vendasPorFechamento";

/*
 * Vendas: o valor lançado no card que virou negócio fechado.
 *
 * O CRM já sabia contar isto — é exatamente a condição que dispara o
 * `Purchase` para a Meta e para o Google (`SendTicketConversionService`):
 * **valor maior que zero E o card na coluna de fechamento do funil**. O que
 * faltava era o número aparecer para uma pessoa. Até aqui o valor do negócio
 * existia no card do Kanban, um a um, e em nenhum lugar respondia "quanto
 * vendi este mês?" ou "de cada 100 atendimentos, quantos viram venda?".
 *
 * ## Por que o valor sozinho NÃO é venda
 *
 * `/api/kanban/card` aceita `value` no cadastro como valor ESTIMADO — um lead
 * que chegou por formulário com "orçamento de R$ 1.500" não comprou nada. É a
 * coluna de fechamento que diz que o negócio aconteceu, e é a mesma régua que
 * já decide quando a Meta recebe a conversão: duas réguas divergiriam
 * justamente no silêncio, com o relatório contando venda que a Meta não
 * recebeu, ou o contrário.
 *
 * O preço dessa régua é real, e por isso o resumo diz quantos ficaram de
 * fora: medido em 2026-09-18, só a empresa 1 tinha coluna de fechamento
 * configurada no funil, e 4 dos 5 cards com valor na base inteira estavam em
 * empresas sem ela. Sem `valueOutsideClosing` a tela mostraria "0 vendas"
 * para quem lança valor e nunca configurou a coluna — um zero com cara de
 * medição, quando é falta de configuração.
 *
 * ## O corte é o de toda a tela
 *
 * As quatro contas saem da CTE `filtered`, ou seja, dos atendimentos ABERTOS
 * no período. É o que faz a taxa de conversão significar alguma coisa: "dos
 * que começaram em setembro, quantos viraram venda" — numerador e denominador
 * do mesmo conjunto. Cortar a venda pela data de entrada na coluna daria um
 * número mais parecido com "faturamento do mês", mas a taxa deixaria de ser
 * uma fração (venda de setembro sobre atendimento de agosto), e é sobre a
 * taxa que alguém decide verba.
 *
 * ## 2026-11-20: o DINHEIRO passou a cortar pela data da VENDA
 *
 * O parágrafo acima continua valendo para a TAXA, e só para ela. Quantidade,
 * valor, ticket médio e comissão saíam do mesmo recorte — e quem lê "Vendas
 * R$ 3.000" com o filtro em novembro entende "vendi R$ 3.000 em novembro". Não
 * era isso: era "os atendimentos ABERTOS em novembro venderam R$ 3.000". O
 * atendimento é um por contato e só reabre, então toda venda para lead antigo
 * ou cliente que volta caía fora. Medido em novembro/2026: a Empresa 1 tinha 7
 * vendas (R$ 19.832) e o cartão mostrava 1 (R$ 3.000); 10 das 12 empresas com
 * venda lançada mostravam menos do que venderam (294 vendas × 182 na tela).
 *
 * Agora são duas CTEs, uma por pergunta:
 * - `vendas` (a de sempre, coorte): só a TAXA de conversão e o "valor fora da
 *   coluna" saem dela.
 * - `vendas_periodo`: as vendas pela DATA DA VENDA. O QUE é venda e quanto
 *   vale cada uma sai da `fechadasCte` (a mesma das Metas e do relatório de
 *   Vendedores: valor > 0 na coluna de fechamento, venda nova como linha
 *   própria). A DATA é a coluna `vendeuEm` dela: a "Data da venda" que quem
 *   lançou o valor informou (`Tickets.valueAt`, a mesma do Caixa); a venda
 *   nova, na data dela.
 *
 * A data NÃO é a entrada do card na coluna (`TicketTags.createdAt`, a antiga
 * `fechouEm` das Metas), e isso foi medido antes de escolher: essa linha é
 * recriada quando o card sai e volta. Na Infolan, ~93 cards reorganizados na
 * noite de 05/11/2026 viraram "venda de novembro" (234 vendas até o dia 20,
 * contra 121 pela data lançada). O receio com o `valueAt` era "Corrigir o valor"
 * mudar a venda de mês; na base inteira, das 85 correções, 78 foram no mesmo
 * dia do lançamento e nenhuma passou de 30 dias.
 *
 * No mesmo dia o Fabio mandou levar a `vendeuEm` para as Metas e para o
 * relatório de Vendedores: as três telas contam a venda na mesma data.
 *
 * Os DEMAIS filtros da tela continuam valendo (conexão, fila, atendente,
 * etiqueta…): a venda só entra se o atendimento passa neles. Só a data sai do
 * atendimento e vai para a venda — a mesma troca que "Com conversa no período"
 * faz com a mensagem.
 */

/**
 * A CTE `vendas`: uma linha por atendimento do recorte, dizendo se o card está
 * na coluna de fechamento DO FUNIL DELE.
 *
 * O funil segue a régua de `pipelineDoTicket`: o do ticket, ou o padrão da
 * empresa (o de menor `position`) quando o card não tem nenhum — é assim que
 * o `getClosedTagId` decide, e a conversão da Meta com ele.
 *
 * `TicketTags` não tem índice único (a duplicata do ticket 49889 provou isso
 * em 2026-08-31), então o vínculo entra por `DISTINCT` antes do JOIN: uma
 * linha duplicada contaria a mesma venda duas vezes.
 */
export const vendasCte = (origem: string, companyId: number): string => {
  if (!Number.isInteger(companyId) || companyId <= 0) {
    throw new Error(`companyId inválido para a CTE de vendas: ${companyId}`);
  }

  return `vendas AS (
      SELECT f."id",
             coalesce(f."value", 0) AS "value",
             f."commissionAmount",
             f."commissionUserId",
             -- Na coluna de fechamento, OU venda pela régua comum: o card que
             -- já fechou e foi levado para OUTRO funil (2026-11-20). Sem o
             -- segundo, o lead que fechou e foi para "Clientes ativos" não
             -- contava na taxa e aparecia como "valor fora da coluna".
             -- Depende da CTE fechadas_base (vendasNoPeriodoCte), declarada ANTES.
             (fc."ticketId" IS NOT NULL
               OR EXISTS (SELECT 1 FROM fechadas_base fb WHERE fb."id" = f."id")) AS "naColunaDeFechamento",
             -- Vendas NOVAS somadas ao card (o cliente voltou, 2026-11-03):
             -- o valor já está no total; aqui entram na CONTAGEM.
             (SELECT count(*) FROM "TicketValueHistories" h
               WHERE h."ticketId" = f."id" AND h."companyId" = ${companyId}
                 AND h."isAdditionalSale" AND h."value" > h."previousValue") AS "vendasAdicionais"
        FROM ${origem} f
        LEFT JOIN "Pipelines" p
          ON p."id" = coalesce(
               f."pipelineId",
               (SELECT pp."id" FROM "Pipelines" pp
                 WHERE pp."companyId" = ${companyId}
                 ORDER BY pp."position" ASC, pp."id" ASC
                 LIMIT 1)
             )
        -- A MESMA régua de fechamento do resto do relatório (09/10/2026):
        -- coluna marcada no funil, OU papel 'closed', OU nome de fechamento.
        -- Antes só closedTagId valia aqui, e "Vendas" dava 0 em quem fecha
        -- por "Serviço finalizado" sem marcar o funil.
        LEFT JOIN LATERAL (
          SELECT tt."ticketId" FROM "TicketTags" tt
            JOIN "Tags" tg ON tg."id" = tt."tagId"
           WHERE tt."ticketId" = f."id" AND tg."companyId" = ${companyId} AND tg."kanban" = 1
             AND ${EH_COLUNA_DE_FECHAMENTO("tg", "p")}
           LIMIT 1
        ) fc ON TRUE
    )`;
};

/** Só `AAAA-MM-DD` chega ao SQL: a data entra crua na consulta. */
const diaValido = (dia?: string): dia is string =>
  typeof dia === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dia);

/**
 * O corte de datas sobre a coluna da VENDA, com as mesmas pontas `-03:00` que
 * o `buildWhere` usa para a abertura do atendimento. Sem período, sem corte.
 */
const janelaDaVenda = (coluna: string, dateFrom?: string, dateTo?: string): string => {
  const partes: string[] = [];
  if (diaValido(dateFrom)) partes.push(`${coluna} >= '${dateFrom} 00:00:00-03:00'`);
  if (diaValido(dateTo)) partes.push(`${coluna} <= '${dateTo} 23:59:59.999-03:00'`);
  return partes.length ? `AND ${partes.join(" AND ")}` : "";
};

/**
 * As vendas pela data em que FECHARAM (2026-11-20) — ver o cabeçalho.
 *
 * `tickets` é a CTE com os atendimentos que passam nos filtros da tela SEM o
 * corte de datas (a `filaAgora` do serviço). `vendas_periodo` tem uma linha
 * por VENDA (a segunda venda do mesmo card é outra linha, na data dela);
 * `vendas_periodo_base` tem uma por CARD, na data do fechamento, e é dela que
 * a comissão sai — a fotografia da comissão é gravada no card, não na venda.
 */
export const vendasNoPeriodoCte = (
  tickets: string,
  companyId: number,
  dateFrom?: string,
  dateTo?: string
): string => `${fechadasCteDaEmpresa(companyId)},
    vendas_periodo AS (
      SELECT v."id", v."value"
        FROM fechadas v
       WHERE v."id" IN (SELECT tk."id" FROM ${tickets} tk)
         ${janelaDaVenda('v."vendeuEm"', dateFrom, dateTo)}
    ),
    vendas_periodo_base AS (
      SELECT b."id", b."value", b."commissionAmount", b."commissionUserId"
        FROM fechadas_base b
       WHERE b."id" IN (SELECT tk."id" FROM ${tickets} tk)
         ${janelaDaVenda('b."vendeuEm"', dateFrom, dateTo)}
    )`;

/**
 * Os agregados do resumo. Ticket médio e taxa são calculados no servidor, em
 * `resumirVendas`, a partir destes — e não no SQL, para o zero de
 * atendimentos virar `null` e não uma divisão por zero.
 *
 * Quantidade, valor e comissão saem de `vendas_periodo` (data da venda); a
 * coorte (`vendas`) fica só com o numerador da taxa e o "fora da coluna".
 */
export const vendasSelect = (): string => `
      (SELECT count(*) FROM vendas_periodo) AS "salesCount",
      (SELECT coalesce(sum("value"), 0) FROM vendas_periodo) AS "salesValue",
      -- O numerador da TAXA de conversão: dos atendimentos ABERTOS no período,
      -- quantos viraram venda. Não é o número do cartão "Vendas".
      (SELECT coalesce(sum(1 + "vendasAdicionais"), 0) FROM vendas
        WHERE "naColunaDeFechamento" AND "value" > 0) AS "cohortSalesCount",
      -- Valor lançado num card que NÃO está na coluna de fechamento: ou é
      -- valor estimado, ou a empresa nunca configurou a coluna. Vai colado ao
      -- número de vendas, para "0 vendas" não se ler como "ninguém vendeu".
      (SELECT count(*) FROM vendas
        WHERE NOT "naColunaDeFechamento" AND "value" > 0) AS "valueOutsideClosing",
      -- A comissão é a FOTOGRAFIA gravada no card ao fechar (% e beneficiário
      -- congelados), somada aqui — nunca recalculada pelo % atual de ninguém.
      (SELECT coalesce(sum("commissionAmount"), 0) FROM vendas_periodo_base) AS "commissionValue",
      -- Venda sem comissão gravada: nem o atendente nem a empresa tinham %.
      -- Vai à parte para o R$ 0 não se ler como "ninguém ganhou comissão".
      (SELECT count(*) FROM vendas_periodo_base
        WHERE "commissionAmount" IS NULL) AS "salesWithoutCommission",
      -- Por beneficiário. LEFT JOIN porque a venda sem dono (o aceite pelo
      -- celular não traz identidade) entra com o % padrão e sem nome.
      (SELECT coalesce(json_agg(cu ORDER BY cu.comissao DESC NULLS LAST), '[]'::json) FROM (
        SELECT v."commissionUserId" AS id,
               u."name",
               count(*) AS vendas,
               sum(v."value") AS valor,
               sum(v."commissionAmount") AS comissao
          FROM vendas_periodo_base v
          LEFT JOIN "Users" u ON u."id" = v."commissionUserId"
         GROUP BY 1, 2
      ) cu) AS "commissionByUser"`;

export interface ResumoDeVendas {
  /** vendas FECHADAS no período (valor > 0 na coluna de fechamento), pela data da venda */
  count: number;
  /** soma dos valores vendidos no período, em reais */
  value: number;
  /** valor ÷ vendas; `null` sem venda — zero afirmaria um ticket que não existe */
  averageTicket: number | null;
  /** dos atendimentos ABERTOS no período, quantos viraram venda — o numerador da taxa */
  cohortCount: number;
  /** `cohortCount` ÷ atendimentos do período, em %, uma casa; `null` sem atendimento */
  conversionRate: number | null;
  /** cards com valor lançado fora da coluna de fechamento */
  valueOutsideClosing: number;
  /** soma das comissões gravadas nas vendas, em reais */
  commission: number;
  /** vendas que fecharam sem % configurado (nem do atendente, nem da empresa) */
  salesWithoutCommission: number;
  /** a repartição por beneficiário; `id`/`name` nulos = venda sem dono */
  commissionByUser: Array<{
    id: number | null;
    name: string | null;
    sales: number;
    value: number;
    commission: number | null;
  }>;
}

/** Duas casas, porque é dinheiro; `Number(null)` seria 0 e mentiria. */
const dinheiro = (valor: unknown): number =>
  Math.round((Number(valor) || 0) * 100) / 100;

/**
 * A taxa de conversão: vendas sobre os atendimentos do período.
 *
 * Uma casa decimal, como `taxaDeFechamento`: a maioria das empresas vai
 * viver abaixo de 10%, e inteiro transformaria 2,4% em "2%". `null` sem
 * atendimento — 0% afirmaria um fracasso que não aconteceu.
 */
export const taxaDeConversao = (
  vendas: number,
  atendimentos: number
): number | null => {
  if (!atendimentos) return null;
  return Math.round((vendas / atendimentos) * 1000) / 10;
};

/** O ticket médio. `null` sem venda: não há o que dividir. */
export const ticketMedio = (valor: number, vendas: number): number | null => {
  if (!vendas) return null;
  return Math.round((valor / vendas) * 100) / 100;
};

export const resumirVendas = (row: any, atendimentos: number): ResumoDeVendas => {
  const count = toNumber(row?.salesCount);
  const value = dinheiro(row?.salesValue);
  // A taxa é da COORTE (abertos no período que viraram venda); o cartão de
  // vendas é do PERÍODO. Misturar os dois daria "7 vendas em 3 atendimentos".
  const cohortCount = toNumber(row?.cohortSalesCount);

  return {
    count,
    value,
    averageTicket: ticketMedio(value, count),
    cohortCount,
    conversionRate: taxaDeConversao(cohortCount, atendimentos),
    valueOutsideClosing: toNumber(row?.valueOutsideClosing),
    commission: dinheiro(row?.commissionValue),
    salesWithoutCommission: toNumber(row?.salesWithoutCommission),
    commissionByUser: (row?.commissionByUser || []).map((u: any) => ({
      id: u?.id === null || u?.id === undefined ? null : toNumber(u.id),
      name: u?.name ?? null,
      sales: toNumber(u?.vendas),
      value: dinheiro(u?.valor),
      // `null` quando NENHUMA venda daquela pessoa tem comissão gravada:
      // somar nulos dá nulo no Postgres, e aqui isso é a resposta certa.
      commission:
        u?.comissao === null || u?.comissao === undefined
          ? null
          : dinheiro(u.comissao)
    }))
  };
};
