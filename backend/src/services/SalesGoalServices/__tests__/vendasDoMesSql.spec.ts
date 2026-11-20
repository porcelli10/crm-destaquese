jest.mock("../../../database", () => ({}));
jest.mock("../../../models/User", () => ({}));
jest.mock("../../../models/SalesGoal", () => ({}));

import { vendasDoMesSql, ligacoesDoMesSql } from "../PainelDeMetasService";

describe("vendasDoMesSql", () => {
  it("usa a régua de venda dos Relatórios e corta pela DATA DA VENDA, não pela entrada na coluna", () => {
    expect(vendasDoMesSql).toContain(`coalesce(t."value", 0) > 0`);
    expect(vendasDoMesSql).toContain(`tt."tagId" IN (SELECT fc."id" FROM fechamento fc)`);
    expect(vendasDoMesSql).toContain(`"vendeuEm" >= :inicio AND "vendeuEm" < :fim`);
    // a data lançada vence; a entrada na coluna só vale para o card sem ela
    expect(vendasDoMesSql).toContain(`CASE WHEN t."valueAt" IS NOT NULL THEN t."valueAt"`);
    expect(vendasDoMesSql).not.toContain(`"fechouEm"`);
  });

  /*
   * A régua de QUEM leva a venda mudou em 2026-09-25, e as Metas vão de carona
   * porque compartilham a `fechadasCte` — que é o ponto de ela existir. Era
   * `coalesce(commissionUserId, userId)`, e creditava a venda a ninguém: quem
   * trabalha pelo Kanban não ACEITA o atendimento, então `Tickets.userId` fica
   * nulo, e `commissionUserId` só congela onde existe % de comissão (nenhuma
   * empresa tem). A meta individual ficava zerada com o vendedor tendo vendido.
   */
  it("credita a venda a quem MOVEU o card para a coluna de fechamento", () => {
    expect(vendasDoMesSql).toContain(`e."type" = 'column_changed'`);
    expect(vendasDoMesSql).toContain(
      `e."payload"->>'toTagId' IN (SELECT CAST(fc."id" AS text) FROM fechamento fc)`
    );
    // A fotografia da comissão continua vencendo, e o dono do atendimento
    // continua sendo o último recurso.
    expect(vendasDoMesSql).toContain(`t."commissionUserId"`);
    expect(vendasDoMesSql).toContain(`t."userId"`);
  });

  it("todo :nome tem valor nos replacements", () => {
    const nomes = new Set(vendasDoMesSql.match(/:(\w+)/g));
    expect([...nomes].sort()).toEqual([":companyId", ":fim", ":inicio"]);
  });
});

describe("ligacoesDoMesSql", () => {
  it("atendida é `encerrada` e o tempo soma só as atendidas, da empresa e do mês", () => {
    expect(ligacoesDoMesSql).toContain(`count(*) FILTER (WHERE c."status" = 'encerrada') AS "answeredCalls"`);
    expect(ligacoesDoMesSql).toContain(`sum(c."durationSec") FILTER (WHERE c."status" = 'encerrada')`);
    expect(ligacoesDoMesSql).toContain(`c."companyId" = :companyId`);
    expect(ligacoesDoMesSql).toContain(`c."createdAt" >= :inicio AND c."createdAt" < :fim`);
  });
});

/*
 * Mais de uma coluna de fechamento (2026-10-12): as Metas leem a MESMA régua
 * do relatório e da conversão — a coluna marcada no funil, papel 'closed' ou
 * nome de fechamento. Antes contavam só a marcada, e card com valor em
 * "Serviço finalizado" era venda no relatório e não era na meta.
 */
describe("as colunas de fechamento", () => {
  it("vêm da régua compartilhada, com papel 'closed' e nunca 'lost'", () => {
    expect(vendasDoMesSql).toContain(`fechamento AS (`);
    expect(vendasDoMesSql).toContain(`."papel" = 'closed'`);
    expect(vendasDoMesSql).toContain(`."papel" IS DISTINCT FROM 'lost'`);
    expect(vendasDoMesSql).not.toContain(`p."closedTagId" IS NOT NULL`);
  });
});
