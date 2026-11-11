import {
  ORIGENS_QUE_SINCRONIZAM,
  planejarSincronizacao
} from "../origemDaSincronizacao";

const mlc = (companyId: number) => ({
  companyId,
  provider: "minhalojaconectada"
});
const nex = (companyId: number) => ({ companyId, provider: "nex" });

describe("planejarSincronizacao", () => {
  it("manda cada empresa para o serviço da origem DELA", () => {
    const { sincronizar, ambiguas } = planejarSincronizacao([
      mlc(18),
      nex(28)
    ]);

    expect(ambiguas).toEqual([]);
    expect(sincronizar).toEqual([
      { companyId: 18, provider: "minhalojaconectada" },
      { companyId: 28, provider: "nex" }
    ]);
  });

  /*
   * O defeito medido em 2026-08-28: o laço antigo chamava o serviço do Minha
   * Loja Conectada para TODA linha ativa, e a empresa 28 (Nex) nunca era
   * sincronizada — exatamente a dor que o job veio resolver.
   */
  it("a empresa que só tem Nex ENTRA na rodada", () => {
    const { sincronizar } = planejarSincronizacao([nex(28)]);

    expect(sincronizar).toHaveLength(1);
    expect(sincronizar[0].provider).toBe("nex");
  });

  it("origem que não sincroniza catálogo fica de fora, sem virar erro", () => {
    const { sincronizar, ambiguas } = planejarSincronizacao([
      { companyId: 1, provider: "pedrinho" },
      { companyId: 1, provider: "qualquer-coisa-nova" }
    ]);

    expect(sincronizar).toEqual([]);
    expect(ambiguas).toEqual([]);
  });

  /*
   * Duas origens na mesma empresa seriam dois sistemas escrevendo o mesmo
   * saldo, com a última rodada vencendo. Recusar em voz alta é o certo;
   * escolher uma calada trocaria a fonte de estoque sem ninguém pedir.
   */
  it("empresa com DUAS origens não sincroniza nenhuma, e é reportada", () => {
    const { sincronizar, ambiguas } = planejarSincronizacao([
      mlc(7),
      nex(7),
      mlc(18)
    ]);

    expect(sincronizar).toEqual([
      { companyId: 18, provider: "minhalojaconectada" }
    ]);
    expect(ambiguas).toEqual([
      { companyId: 7, providers: ["minhalojaconectada", "nex"] }
    ]);
  });

  it("a linha de uma empresa não contamina a de outra", () => {
    const { sincronizar, ambiguas } = planejarSincronizacao([
      mlc(7),
      nex(7),
      nex(28)
    ]);

    expect(sincronizar).toEqual([{ companyId: 28, provider: "nex" }]);
    expect(ambiguas.map(a => a.companyId)).toEqual([7]);
  });

  it("a ordem é estável, não a que o banco devolveu", () => {
    const desordenado = planejarSincronizacao([nex(28), mlc(18), nex(3)]);
    const ordenado = planejarSincronizacao([nex(3), mlc(18), nex(28)]);

    expect(desordenado.sincronizar.map(i => i.companyId)).toEqual([3, 18, 28]);
    expect(desordenado).toEqual(ordenado);
  });

  it("lista vazia é rodada vazia, não erro", () => {
    expect(planejarSincronizacao([])).toEqual({
      sincronizar: [],
      ambiguas: []
    });
  });

  it("o PEDRINHO não está entre as origens que sincronizam", () => {
    expect(ORIGENS_QUE_SINCRONIZAM).toEqual([
      "minhalojaconectada",
      "nex",
      "smartpos",
      "gestaoclick",
      "virabc"
    ]);
    expect(ORIGENS_QUE_SINCRONIZAM).not.toContain("pedrinho");
  });

  it("a SmartPOS sozinha numa empresa é sincronizada", () => {
    const plano = planejarSincronizacao([{ companyId: 50, provider: "smartpos" }]);
    expect(plano.sincronizar).toEqual([{ companyId: 50, provider: "smartpos" }]);
    expect(plano.ambiguas).toEqual([]);
  });
});
