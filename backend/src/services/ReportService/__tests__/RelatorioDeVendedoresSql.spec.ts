jest.mock("../../../database", () => ({}));
jest.mock("../../../models/User", () => ({}));

import { eventosSql, vendasSql, atendimentosSql, ligacoesSql } from "../RelatorioDeVendedoresService";

const nomes = (sql: string) => [...new Set(sql.match(/:(\w+)/g))].sort();

describe("relatório de vendedores — SQL", () => {
  it("todo :nome tem valor nos replacements (sem ::cast escondido)", () => {
    for (const sql of [eventosSql, vendasSql, atendimentosSql, ligacoesSql]) {
      expect(nomes(sql).every(n => [":companyId", ":fim", ":inicio"].includes(n))).toBe(true);
    }
  });

  it("ligações: atendida é `encerrada`, tempo só das atendidas, recusada não conta", () => {
    expect(ligacoesSql).toContain(`AT TIME ZONE 'America/Sao_Paulo'`);
    expect(ligacoesSql).toContain(`count(*) FILTER (WHERE c."status" = 'encerrada') AS "atendidas"`);
    expect(ligacoesSql).toContain(`sum(c."durationSec") FILTER (WHERE c."status" = 'encerrada')`);
    expect(ligacoesSql).toContain(`c."status" <> 'falhou'`);
  });

  it("o dia é o civil do Brasil", () => {
    expect(eventosSql).toContain(`AT TIME ZONE 'America/Sao_Paulo'`);
    expect(vendasSql).toContain(`AT TIME ZONE 'America/Sao_Paulo'`);
  });

  it("venda de ligação é a que quem fechou marcou como ligação", () => {
    expect(vendasSql).toContain(`"saleChannel" = 'ligacao'`);
    expect(vendasSql).toContain(`"saleChannel" IS NULL`);
  });

  it("vendas usam a régua compartilhada com as Metas", () => {
    expect(vendasSql).toContain(`tt."tagId" IN (SELECT fc."id" FROM fechamento fc)`);
  });

  /*
   * A correção de 2026-09-25. A régua era `coalesce(commissionUserId, userId)`
   * e creditava a venda a NINGUÉM em quase toda a base: `Tickets.userId` só é
   * preenchido por quem ACEITA o atendimento no painel, e quem trabalha pelo
   * Kanban não aceita nada (13 das 13 vendas da Empresa 1 sem dono, medido);
   * `commissionUserId` nunca está preenchido, porque só congela onde existe %
   * de comissão — e nenhuma empresa tem. O sintoma era literalmente "o vendedor
   * fechou a venda e o valor não subiu no relatório dele".
   */
  describe("quem leva a venda", () => {
    it("é quem MOVEU o card para a coluna de fechamento", () => {
      expect(vendasSql).toContain(`e."type" = 'column_changed'`);
      expect(vendasSql).toContain(`e."payload"->>'toTagId' IN (SELECT CAST(fc."id" AS text) FROM fechamento fc)`);
    });

    it("o mais RECENTE — card que volta a fechar é de quem fechou desta vez", () => {
      expect(vendasSql).toContain(`ORDER BY e."createdAt" DESC`);
    });

    it("só evento COM autor: automação e API externa não viram vendedor", () => {
      expect(vendasSql).toContain(`e."userId" IS NOT NULL`);
    });

    it("a precedência é comissão congelada → quem fechou → dono do atendimento", () => {
      // A ordem importa: a comissão é a fotografia deliberada de quem recebe, e
      // o dono do atendimento é o último recurso — não o primeiro. O `coalesce`
      // devolve o primeiro que não for nulo, então quem estiver escrito antes
      // ganha a venda.
      const bloco = vendasSql.slice(
        vendasSql.indexOf("coalesce("),
        vendasSql.indexOf(`AS "vendedor"`)
      );

      expect(bloco.indexOf(`t."commissionUserId"`)).toBeLessThan(
        bloco.indexOf(`e."type" = 'column_changed'`)
      );
      expect(bloco.indexOf(`e."type" = 'column_changed'`)).toBeLessThan(
        bloco.lastIndexOf(`t."userId"`)
      );
    });

    it("o evento é escopado pela EMPRESA, não só pelo ticket", () => {
      expect(vendasSql).toContain(`e."companyId" = t."companyId"`);
    });

    it("CAST(... AS text) e nunca `::text` — o `::` esbarra no :nome do Sequelize", () => {
      expect(vendasSql).not.toContain("::");
    });
  });
});
