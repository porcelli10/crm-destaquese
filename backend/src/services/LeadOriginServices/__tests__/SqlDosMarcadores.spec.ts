/*
 * O SQL que chega ao driver.
 *
 * Estes testes existem porque a mesma consulta quebrou DUAS vezes no deploy de
 * 2026-08-19, e nenhuma das duas falhas aparece em `tsc`, em teste com model
 * mockado, nem rodando a consulta no `psql`:
 *
 * 1. `[[:space:]]` casa com o padrão `:nome` que o Sequelize troca por
 *    replacement, e a chamada morre com "Named parameter :space has no value".
 * 2. `'\s+'` num template literal vira `'s+'` — o JavaScript descarta a barra
 *    de um escape que não conhece. Aí não falha nada: passa a colapsar
 *    sequências da LETRA s, e os marcadores deixam de casar entre si em
 *    silêncio.
 *
 * Por isso o teste olha a STRING que foi passada ao `query`, e não o resultado.
 */

jest.mock("../../../database", () => ({
  __esModule: true,
  default: { query: jest.fn() }
}));

jest.mock("../../../models/LeadOriginRule", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));

jest.mock("../../../models/TicketOrigin", () => ({
  __esModule: true,
  default: { bulkCreate: jest.fn(), count: jest.fn() }
}));

import SugerirMarcadoresService from "../SugerirMarcadoresService";
import AplicarRegraAoHistoricoService from "../AplicarRegraAoHistoricoService";
import sequelize from "../../../database";
import LeadOriginRule from "../../../models/LeadOriginRule";
import TicketOrigin from "../../../models/TicketOrigin";

const mock = (fn: any) => fn as jest.Mock;

const sqlDaChamada = (n = 0): string =>
  String(mock(sequelize.query).mock.calls[n][0]);

const opcoesDaChamada = (n = 0): any =>
  mock(sequelize.query).mock.calls[n][1];

beforeEach(() => {
  jest.clearAllMocks();
  mock(sequelize.query).mockResolvedValue([]);
  mock(LeadOriginRule.findAll).mockResolvedValue([]);
  mock(TicketOrigin.count).mockResolvedValue(0);
});

const cadaConsulta: Array<[string, () => Promise<any>]> = [
  ["sugestões", () => SugerirMarcadoresService({ companyId: 9 })],
  [
    "backfill",
    () =>
      AplicarRegraAoHistoricoService({
        id: 1,
        companyId: 9,
        marcador: "ola, vim do google",
        plataforma: "google",
        campanha: "Campanha notebook",
        status: "confirmada"
      } as any)
  ]
];

describe.each(cadaConsulta)("o SQL de %s", (_nome, executar) => {
  it("colapsa ESPAÇO, e não a letra s", async () => {
    await executar();
    const sql = sqlDaChamada();

    // A barra tem de sobreviver até aqui. Sem ela, `'s+'` colapsaria "asssim"
    // em "asim" e nenhum marcador casaria com ele mesmo.
    expect(sql).toContain("'\\s+'");
    expect(sql).not.toContain("'s+'");
  });

  it("não usa a classe POSIX que o Sequelize confunde com replacement", async () => {
    await executar();
    expect(sqlDaChamada()).not.toContain("[[:space:]]");
  });

  it("todo `:nome` no SQL tem valor em replacements", async () => {
    // A regra geral por trás das duas falhas: qualquer `:algo` que sobre na
    // consulta e não esteja em `replacements` derruba a chamada em runtime.
    await executar();
    const sql = sqlDaChamada();
    const opcoes = opcoesDaChamada();

    const nomes = Array.from(sql.matchAll(/(?<![:\w]):([a-zA-Z_]\w*)/g)).map(
      m => m[1]
    );
    expect(nomes.length).toBeGreaterThan(0);

    nomes.forEach(nome => {
      expect(opcoes.replacements).toHaveProperty(nome);
    });
  });
});

describe("a normalização é a MESMA nos dois caminhos", () => {
  it("sugestão e backfill usam a mesma expressão de marcador", async () => {
    // Se divergirem, uma frase confirmada na tela não encontraria os
    // atendimentos que a originaram — e nada acusaria isso.
    await SugerirMarcadoresService({ companyId: 9 });
    const sugestao = sqlDaChamada();

    jest.clearAllMocks();
    mock(sequelize.query).mockResolvedValue([]);
    mock(TicketOrigin.count).mockResolvedValue(0);

    await AplicarRegraAoHistoricoService({
      id: 1,
      companyId: 9,
      marcador: "x",
      plataforma: "google",
      status: "confirmada"
    } as any);
    const backfill = sqlDaChamada();

    const soANormalizacao = (sql: string) =>
      (sql.match(/btrim\(regexp_replace\(translate\([^;]*?'g'\)\)/) || [""])[0]
        .replace(/p\.body/g, "CORPO")
        .replace(/m\.body/g, "CORPO");

    expect(soANormalizacao(sugestao)).not.toBe("");
    expect(soANormalizacao(sugestao)).toBe(soANormalizacao(backfill));
  });
});

describe("o backfill", () => {
  it("não grava nada quando a regra não está confirmada", async () => {
    await AplicarRegraAoHistoricoService({
      id: 1,
      companyId: 9,
      marcador: "x",
      plataforma: "google",
      status: "ignorada"
    } as any);

    expect(sequelize.query).not.toHaveBeenCalled();
    expect(TicketOrigin.bulkCreate).not.toHaveBeenCalled();
  });

  it("conta na TABELA, e não pelo que o insert devolveu", async () => {
    // Com `ignoreDuplicates` o Postgres não informa quantas linhas o conflito
    // descartou: anunciar o número pedido faria a tela dizer "982 marcados"
    // numa segunda rodada que não marcou nenhum.
    mock(sequelize.query).mockResolvedValue([
      { ticketId: 1 },
      { ticketId: 2 },
      { ticketId: 3 }
    ]);
    mock(TicketOrigin.count).mockResolvedValue(982);

    const total = await AplicarRegraAoHistoricoService({
      id: 7,
      companyId: 9,
      marcador: "x",
      plataforma: "google",
      status: "confirmada"
    } as any);

    expect(total).toBe(982);
    expect(TicketOrigin.count).toHaveBeenCalledWith({ where: { ruleId: 7 } });
  });
});
