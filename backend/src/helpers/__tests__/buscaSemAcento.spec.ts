import {
  ACENTOS_DE,
  ACENTOS_PARA,
  semAcento,
  colunaSemAcento
} from "../buscaSemAcento";

describe("semAcento", () => {
  it("tira o acento e baixa a caixa", () => {
    expect(semAcento("CÂMERA")).toBe("camera");
    expect(semAcento("Botão")).toBe("botao");
    expect(semAcento("PROMOÇÃO")).toBe("promocao");
    expect(semAcento("ESTAÇÃO YAXUN")).toBe("estacao yaxun");
  });

  it("não mexe no que não tem acento", () => {
    expect(semAcento("tela iphone 11")).toBe("tela iphone 11");
    expect(semAcento("SJ-1602C")).toBe("sj-1602c");
  });

  it("cobre as vogais acentuadas do português", () => {
    expect(semAcento("áàâãä éèêë íìîï óòôõö úùûü")).toBe("aaaaa eeee iiii ooooo uuuu");
  });

  it("aguenta entrada vazia ou nula", () => {
    expect(semAcento("")).toBe("");
    expect(semAcento(undefined as any)).toBe("");
    expect(semAcento(null as any)).toBe("");
  });

  /*
   * Os dois lados da comparação usam o MESMO mapa: o termo digitado passa por
   * `semAcento` e a coluna por `translate(...)` no banco. Se alguém
   * acrescentar um caractere só em uma das pontas, o `translate` do Postgres
   * ignora o excesso em silêncio e a busca falha exatamente naquele
   * caractere — sem erro em lugar nenhum.
   */
  it("os dois lados do mapa têm o mesmo tamanho", () => {
    expect(ACENTOS_PARA).toHaveLength(ACENTOS_DE.length);
  });

  it("nenhum caractere repetido no mapa de origem", () => {
    expect(new Set(ACENTOS_DE.split("")).size).toBe(ACENTOS_DE.length);
  });

  it("o mapa é todo minúsculo — a caixa quem baixa é o lower", () => {
    expect(ACENTOS_DE).toBe(ACENTOS_DE.toLowerCase());
    expect(ACENTOS_PARA).toBe(ACENTOS_PARA.toLowerCase());
  });
});

describe("colunaSemAcento", () => {
  it("monta translate(lower(coluna), de, para)", () => {
    const expressao: any = colunaSemAcento("name");

    expect(expressao.fn).toBe("translate");
    expect(expressao.args[0].fn).toBe("lower");
    expect(expressao.args[0].args[0].col).toBe("name");
    expect(expressao.args[1]).toBe(ACENTOS_DE);
    expect(expressao.args[2]).toBe(ACENTOS_PARA);
  });
});
