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
  default: { bulkCreate: jest.fn(), update: jest.fn(), count: jest.fn() }
}));

import SugerirMarcadoresService from "../SugerirMarcadoresService";
import AplicarRegraAoHistoricoService from "../AplicarRegraAoHistoricoService";
import sequelize from "../../../database";
import LeadOriginRule from "../../../models/LeadOriginRule";
import TicketOrigin from "../../../models/TicketOrigin";
import {
  expressaoDoMarcador,
  PADRAO_DE_INVISIVEIS_SQL
} from "../../../helpers/marcadorDeOrigem";
import { PADRAO_DO_CODIGO_SQL } from "../../../helpers/codigoDeOrigem";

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
  mock(TicketOrigin.bulkCreate).mockImplementation(async (l: any) => l);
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
  /*
   * A versão anterior deste teste extraía a expressão do SQL com um regex, e
   * ele quebrou no dia em que a expressão ganhou um `regexp_replace` a mais
   * (a remoção do código de origem da fatia 2). O regex estava testando a
   * FORMA da expressão, que pode mudar de propósito.
   *
   * O que precisa ser verdade é outra coisa: as duas consultas usam o que
   * `expressaoDoMarcador` devolve, sem reescrever nada por conta própria.
   * Comparar contra o helper sobrevive a qualquer mudança na expressão e
   * continua pegando a divergência, que é o defeito real.
   */
  it("as duas consultas usam a expressão do helper, não uma cópia", async () => {
    await SugerirMarcadoresService({ companyId: 9 });
    expect(sqlDaChamada()).toContain(expressaoDoMarcador("p.body"));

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
    expect(sqlDaChamada()).toContain(expressaoDoMarcador("m.body"));
  });

  it("a expressão remove o código ANTES de colapsar o espaço", async () => {
    // Invertendo a ordem, sobraria o buraco que o código deixou e a frase não
    // casaria com a mesma frase sem código.
    const sql = expressaoDoMarcador("x");
    const posCodigo = sql.indexOf(PADRAO_DO_CODIGO_SQL);
    const posEspaco = sql.indexOf("'\\s+'");

    expect(posCodigo).toBeGreaterThan(-1);
    expect(posEspaco).toBeGreaterThan(-1);
    expect(posCodigo).toBeLessThan(posEspaco);
  });

  it("a expressão remove os invisíveis ANTES do código", async () => {
    // Um [g...] recheado de caracteres de largura zero só é reconhecido depois
    // de limpo. E o padrão vai com DUAS barras, como o '\\s+': o
    // JavaScript descarta a barra de um escape que não conhece, e é o Postgres
    // que tem de ler o \\uXXXX.
    const sql = expressaoDoMarcador("x");
    const posInvisiveis = sql.indexOf(PADRAO_DE_INVISIVEIS_SQL);
    const posCodigo = sql.indexOf(PADRAO_DO_CODIGO_SQL);

    expect(posInvisiveis).toBeGreaterThan(-1);
    expect(posInvisiveis).toBeLessThan(posCodigo);
    expect(sql).toContain("'[\\u00AD");
    expect(sql).not.toContain("'[u00AD");
  });
});

describe("o SQL de sugestões", () => {
  it("agrupa em COLLATE \"C\", não na collation do banco", async () => {
    // Medido na CB CONECT em 2026-09-11: 641 linhas com caracteres de largura
    // zero levavam 104 s para ordenar em en_US.utf8, e 0,24 s em "C". A
    // normalização já os tira; o COLLATE é a rede para o próximo caractere
    // que a lista não conhece.
    await SugerirMarcadoresService({ companyId: 25 });
    const sql = sqlDaChamada();
    expect(sql).toContain(`(${expressaoDoMarcador("p.body")}) COLLATE "C" AS marcador`);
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
