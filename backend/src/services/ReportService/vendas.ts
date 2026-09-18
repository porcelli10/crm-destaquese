import { toNumber } from "./messageTimes";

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
             (fc."ticketId" IS NOT NULL) AS "naColunaDeFechamento"
        FROM ${origem} f
        LEFT JOIN "Pipelines" p
          ON p."id" = coalesce(
               f."pipelineId",
               (SELECT pp."id" FROM "Pipelines" pp
                 WHERE pp."companyId" = ${companyId}
                 ORDER BY pp."position" ASC, pp."id" ASC
                 LIMIT 1)
             )
        LEFT JOIN (
          SELECT DISTINCT tt."ticketId", tt."tagId" FROM "TicketTags" tt
        ) fc ON fc."ticketId" = f."id" AND fc."tagId" = p."closedTagId"
    )`;
};

/**
 * Os três agregados do resumo. Ticket médio e taxa são calculados no
 * servidor, em `resumirVendas`, a partir destes — e não no SQL, para o zero de
 * atendimentos virar `null` e não uma divisão por zero.
 */
export const vendasSelect = (): string => `
      (SELECT count(*) FROM vendas
        WHERE "naColunaDeFechamento" AND "value" > 0) AS "salesCount",
      (SELECT coalesce(sum("value"), 0) FROM vendas
        WHERE "naColunaDeFechamento" AND "value" > 0) AS "salesValue",
      -- Valor lançado num card que NÃO está na coluna de fechamento: ou é
      -- valor estimado, ou a empresa nunca configurou a coluna. Vai colado ao
      -- número de vendas, para "0 vendas" não se ler como "ninguém vendeu".
      (SELECT count(*) FROM vendas
        WHERE NOT "naColunaDeFechamento" AND "value" > 0) AS "valueOutsideClosing"`;

export interface ResumoDeVendas {
  /** atendimentos que viraram venda (valor > 0 na coluna de fechamento) */
  count: number;
  /** soma dos valores vendidos, em reais */
  value: number;
  /** valor ÷ vendas; `null` sem venda — zero afirmaria um ticket que não existe */
  averageTicket: number | null;
  /** vendas ÷ atendimentos do período, em %, uma casa; `null` sem atendimento */
  conversionRate: number | null;
  /** cards com valor lançado fora da coluna de fechamento */
  valueOutsideClosing: number;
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

  return {
    count,
    value,
    averageTicket: ticketMedio(value, count),
    conversionRate: taxaDeConversao(count, atendimentos),
    valueOutsideClosing: toNumber(row?.valueOutsideClosing)
  };
};
