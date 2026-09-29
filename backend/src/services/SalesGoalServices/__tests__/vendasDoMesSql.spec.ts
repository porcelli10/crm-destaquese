jest.mock("../../../database", () => ({}));
jest.mock("../../../models/User", () => ({}));
jest.mock("../../../models/SalesGoal", () => ({}));

import { vendasDoMesSql, ligacoesDoMesSql } from "../PainelDeMetasService";

describe("vendasDoMesSql", () => {
  it("usa a régua de venda dos Relatórios e corta pela entrada na coluna de fechamento", () => {
    expect(vendasDoMesSql).toContain(`coalesce(t."value", 0) > 0`);
    expect(vendasDoMesSql).toContain(`tt."tagId" = p."closedTagId"`);
    expect(vendasDoMesSql).toContain(`"fechouEm" >= :inicio AND "fechouEm" < :fim`);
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
      `e."payload"->>'toTagId' = CAST(p."closedTagId" AS text)`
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
