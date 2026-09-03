import { casaComBusca } from "../buscaDeEmpresas";
import { semAcento } from "../buscaSemAcento";

/**
 * A busca da lista de empresas (Configuracoes, empresa 1).
 *
 * A base real tem 38 empresas com ids ate 43 (esparsos), 37 com e-mail, 12 com
 * telefone e 3 nomes com acento — medido em 2026-09-03. Os casos abaixo sao
 * desses formatos, e nao inventados.
 */

const empresa = (extra) => ({
  id: 1,
  name: "Destaque-se",
  email: "contato@destaqueseagora.com.br",
  phone: "",
  ...extra,
});

describe("casaComBusca", () => {
  it("termo vazio nao filtra nada", () => {
    expect(casaComBusca(empresa(), "")).toBe(true);
    expect(casaComBusca(empresa(), "   ")).toBe(true);
  });

  it("acha por pedaco do nome, sem ligar para maiuscula", () => {
    const e = empresa({ name: "Raphael - RaphaTech" });

    expect(casaComBusca(e, "rapha")).toBe(true);
    expect(casaComBusca(e, "RAPHATECH")).toBe(true);
    expect(casaComBusca(e, "tech")).toBe(true);
  });

  /*
   * Os tres nomes acentuados da base sao exatamente os que alguem procuraria e
   * nao acharia. Tem de casar nos DOIS sentidos.
   */
  it("acento nao esconde a empresa, nos dois sentidos", () => {
    const referencia = empresa({ name: "Bruno - Referencia Cell" });
    const otica = empresa({ name: "Eder - Otica Ipes" });

    expect(casaComBusca({ ...referencia, name: "Bruno - Referência Cell" }, "referencia")).toBe(true);
    expect(casaComBusca(referencia, "referência")).toBe(true);
    expect(casaComBusca({ ...otica, name: "Eder - Ótica Ipês" }, "otica")).toBe(true);
    expect(casaComBusca(otica, "ÓTICA")).toBe(true);
  });

  it("acha por e-mail", () => {
    expect(casaComBusca(empresa(), "destaqueseagora")).toBe(true);
    expect(casaComBusca(empresa({ email: null }), "destaqueseagora")).toBe(false);
  });

  /*
   * O id e a forma como esta operacao nomeia a empresa ("empresa 21"), entao
   * ele casa — mas por IGUALDADE.
   */
  it("acha pelo numero da empresa", () => {
    expect(casaComBusca(empresa({ id: 21 }), "21")).toBe(true);
    expect(casaComBusca(empresa({ id: 9 }), "9")).toBe(true);
  });

  it("o id NAO casa por pedaco — senao 1 traria 10, 11, 21 e 31", () => {
    expect(casaComBusca(empresa({ id: 21 }), "2")).toBe(false);
    expect(casaComBusca(empresa({ id: 21 }), "1")).toBe(false);
    expect(casaComBusca(empresa({ id: 43 }), "4")).toBe(false);
  });

  /*
   * "cell 21" e uma busca por nome que por acaso tem digitos. Comparar com o
   * id ali devolveria a empresa 21 no meio de uma busca por outra coisa.
   */
  it("termo com letra e digito nao vira busca por id", () => {
    expect(casaComBusca(empresa({ id: 21, name: "Ritech" }), "cell 21")).toBe(false);
  });

  it("acha pelo telefone, ignorando a formatacao dos dois lados", () => {
    const e = empresa({ phone: "(31) 98765-4321" });

    expect(casaComBusca(e, "98765")).toBe(true);
    expect(casaComBusca(e, "987 65")).toBe(true);
    expect(casaComBusca(e, "31")).toBe(false);
  });

  /*
   * Com menos de 3 digitos o telefone casaria com quase todos os 12 que tem
   * telefone, e enterraria o id exato que a pessoa digitou.
   */
  it("menos de 3 digitos NAO busca telefone", () => {
    const e = empresa({ id: 5, phone: "31987654321" });

    expect(casaComBusca(e, "98")).toBe(false);
    expect(casaComBusca(e, "987")).toBe(true);
    expect(casaComBusca(e, "5")).toBe(true); // achou pelo id, nao pelo telefone
  });

  it("empresa sem telefone nao quebra nem casa por engano", () => {
    expect(casaComBusca(empresa({ phone: null }), "987")).toBe(false);
    expect(casaComBusca(empresa({ phone: "" }), "987")).toBe(false);
  });

  it("o que nao casa, nao casa", () => {
    expect(casaComBusca(empresa(), "zzzz")).toBe(false);
  });
});

describe("semAcento", () => {
  it("tira acento e baixa a caixa", () => {
    expect(semAcento("Ótica Ipês")).toBe("otica ipes");
    expect(semAcento("Referência")).toBe("referencia");
    expect(semAcento("AÇÃO")).toBe("acao");
  });

  it("nulo e indefinido viram vazio, em vez de quebrar", () => {
    expect(semAcento(null)).toBe("");
    expect(semAcento(undefined)).toBe("");
  });
});
