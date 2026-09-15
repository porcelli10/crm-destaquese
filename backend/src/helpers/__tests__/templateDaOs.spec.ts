jest.mock("../../models/ServiceOrder", () => ({ __esModule: true, default: {} }));

import {
  CORPO_PADRAO,
  VARIAVEIS_PADRAO,
  componentesDoTemplate,
  nomeDeTemplate,
  posicoesDoCorpo,
  problemasDoTemplate,
  situacaoDoTemplateNaMeta
} from "../templateDaOs";

describe("nomeDeTemplate", () => {
  /*
   * A Meta só aceita minúsculas, dígitos e sublinhado. O reflexo de quem digita é
   * escrever "Ordem de Serviço" — com maiúscula, espaço e cedilha.
   */
  it("conserta o que a pessoa digita naturalmente", () => {
    expect(nomeDeTemplate("Ordem de Serviço")).toBe("ordem_de_servico");
  });

  it("tira acento sem apagar a letra", () => {
    // O bloco de diacríticos é aplicado sobre a forma NFD: "ç" vira "c", não some.
    expect(nomeDeTemplate("Envio de Orçamento")).toBe("envio_de_orcamento");
    expect(nomeDeTemplate("ÁÉÍÓÚãõâê")).toBe("aeiouaoae");
  });

  it("não deixa sublinhado sobrando nas pontas", () => {
    expect(nomeDeTemplate("  --O.S.--  ")).toBe("o_s");
  });

  it("colapsa a pontuação em um sublinhado só", () => {
    expect(nomeDeTemplate("os / cliente -- 2026")).toBe("os_cliente_2026");
  });

  it("valor vazio vira string vazia, e quem chama recusa", () => {
    expect(nomeDeTemplate("")).toBe("");
    expect(nomeDeTemplate(null)).toBe("");
    expect(nomeDeTemplate("!!!")).toBe("");
  });
});

describe("posicoesDoCorpo", () => {
  it("acha os marcadores na ordem, sem repetir", () => {
    expect(posicoesDoCorpo("Olá {{1}}, a O.S. {{2}} de {{1}} está pronta")).toEqual([
      1, 2
    ]);
  });

  it("tolera espaço dentro do marcador", () => {
    expect(posicoesDoCorpo("Olá {{ 1 }}")).toEqual([1]);
  });

  it("ordena por NÚMERO, não por texto", () => {
    // Ordenado como texto, {{10}} vem antes de {{2}}.
    expect(posicoesDoCorpo("{{2}} {{10}} {{1}}")).toEqual([1, 2, 10]);
  });

  it("corpo sem variável é lista vazia", () => {
    expect(posicoesDoCorpo("Sua O.S. está pronta")).toEqual([]);
  });
});

describe("problemasDoTemplate", () => {
  const ok = { nome: "ordem_de_servico", corpo: CORPO_PADRAO, variaveis: VARIAVEIS_PADRAO };

  it("o padrão do sistema passa", () => {
    expect(problemasDoTemplate(ok)).toEqual([]);
  });

  it("acusa nome vazio", () => {
    const p = problemasDoTemplate({ ...ok, nome: "" });
    expect(p.map(x => x.campo)).toContain("nome");
  });

  it("acusa corpo vazio", () => {
    const p = problemasDoTemplate({ nome: "x", corpo: "   ", variaveis: [] });
    expect(p.map(x => x.campo)).toContain("corpo");
  });

  it("acusa corpo acima do limite de 1024 da Meta", () => {
    const p = problemasDoTemplate({
      nome: "x",
      corpo: "a".repeat(1025),
      variaveis: []
    });
    expect(p.some(x => x.mensagem.includes("1024"))).toBe(true);
  });

  it("acusa marcador que PULA — {{1}} e {{3}}", () => {
    // A Meta recusa com "invalid parameter", que não diz que o problema é o
    // buraco no meio.
    const p = problemasDoTemplate({
      nome: "x",
      corpo: "Olá {{1}}, veja {{3}}",
      variaveis: ["cliente", "numero"]
    });
    expect(p.some(x => x.mensagem.includes("sem pular"))).toBe(true);
  });

  it("acusa contagem de variável diferente da do texto", () => {
    const p = problemasDoTemplate({
      nome: "x",
      corpo: "Olá {{1}}",
      variaveis: ["cliente", "numero"]
    });
    expect(p.some(x => x.campo === "variaveis")).toBe(true);
  });

  it("acusa variável que não existe na O.S.", () => {
    const p = problemasDoTemplate({
      nome: "x",
      corpo: "Olá {{1}}",
      variaveis: ["signo"]
    });
    expect(p.some(x => x.mensagem.includes("signo"))).toBe(true);
  });

  it("devolve TODOS os problemas de uma vez", () => {
    // Senão a pessoa salva quatro vezes para achar os quatro.
    const p = problemasDoTemplate({ nome: "", corpo: "", variaveis: ["signo"] });
    expect(p.length).toBeGreaterThan(2);
  });

  it("template sem variável nenhuma é legítimo", () => {
    expect(
      problemasDoTemplate({ nome: "x", corpo: "Sua O.S. está pronta.", variaveis: [] })
    ).toEqual([]);
  });
});

describe("componentesDoTemplate", () => {
  it("o HEADER é DOCUMENT e leva o handle no example", () => {
    // Sem o `example.header_handle` a Meta recusa a criação — e é ele que torna o
    // template capaz de carregar o PDF.
    const [header] = componentesDoTemplate({
      corpo: "Olá {{1}}",
      headerHandle: "4::aW1hZ2U=",
      exemplos: ["Maria"]
    });

    expect(header).toEqual({
      type: "HEADER",
      format: "DOCUMENT",
      example: { header_handle: ["4::aW1hZ2U="] }
    });
  });

  it("o body_text é um array DENTRO de um array", () => {
    // Um nível só é recusado pela Meta.
    const [, body] = componentesDoTemplate({
      corpo: "Olá {{1}}, O.S. {{2}}",
      headerHandle: "h",
      exemplos: ["Maria", "0017"]
    });

    expect(body.example).toEqual({ body_text: [["Maria", "0017"]] });
  });

  it("sem variável, o example do body NÃO vai", () => {
    // Mandá-lo vazio é recusado.
    const [, body] = componentesDoTemplate({
      corpo: "Sua O.S. está pronta.",
      headerHandle: "h",
      exemplos: []
    });

    expect(body.example).toBeUndefined();
    expect(body).toEqual({ type: "BODY", text: "Sua O.S. está pronta." });
  });

  it("o corpo vai aparado", () => {
    const [, body] = componentesDoTemplate({
      corpo: "  Olá  ",
      headerHandle: "h",
      exemplos: []
    });

    expect(body.text).toBe("Olá");
  });
});

describe("situacaoDoTemplateNaMeta", () => {
  const doc = { type: "HEADER", format: "DOCUMENT" };
  const body = { type: "BODY", text: "x" };

  /*
   * O caso real de 2026-09-15: template criado pelo próprio painel vinte
   * minutos antes, PENDING, e a tela dizendo "não existe". A resposta certa é
   * "espere", não "crie".
   */
  it("PENDING é 'em análise', não 'não existe'", () => {
    const r = situacaoDoTemplateNaMeta(
      [{ name: "ordem_de_servico", status: "PENDING", language: "pt_BR", components: [doc, body] }],
      "ordem_de_servico",
      "pt_BR"
    );
    expect(r.situacao).toBe("em_analise");
    expect(r.nome).toBe("ordem_de_servico");
  });

  it("IN_APPEAL também é análise — é a revisão da reprovação", () => {
    expect(
      situacaoDoTemplateNaMeta(
        [{ name: "os", status: "IN_APPEAL", language: "pt_BR", components: [doc] }],
        "os",
        "pt_BR"
      ).situacao
    ).toBe("em_analise");
  });

  it("APPROVED com cabeçalho de documento é aprovado", () => {
    expect(
      situacaoDoTemplateNaMeta(
        [{ name: "os", status: "APPROVED", language: "pt_BR", components: [doc, body] }],
        "os",
        "pt_BR"
      ).situacao
    ).toBe("aprovado");
  });

  /*
   * Aprovado não basta: sem HEADER DOCUMENT o template não consegue carregar o
   * PDF, e o envio falharia na Meta por outro motivo, longe da causa.
   */
  it("APPROVED sem cabeçalho de documento é 'sem_documento'", () => {
    expect(
      situacaoDoTemplateNaMeta(
        [{ name: "os", status: "APPROVED", language: "pt_BR", components: [body] }],
        "os",
        "pt_BR"
      ).situacao
    ).toBe("sem_documento");
  });

  it("REJECTED traz o motivo da Meta no detalhe", () => {
    const r = situacaoDoTemplateNaMeta(
      [{ name: "os", status: "REJECTED", language: "pt_BR", rejected_reason: "INVALID_FORMAT", components: [doc] }],
      "os",
      "pt_BR"
    );
    expect(r.situacao).toBe("reprovado");
    expect(r.detalhe).toBe("INVALID_FORMAT");
  });

  it("REJECTED com rejected_reason NONE cai no status como detalhe", () => {
    const r = situacaoDoTemplateNaMeta(
      [{ name: "os", status: "DISABLED", language: "pt_BR", rejected_reason: "NONE", components: [doc] }],
      "os",
      "pt_BR"
    );
    expect(r.situacao).toBe("reprovado");
    expect(r.detalhe).toBe("disabled");
  });

  it("nome que não está na lista é 'não existe'", () => {
    expect(situacaoDoTemplateNaMeta([{ name: "outro", status: "APPROVED", language: "pt_BR" }], "os", "pt_BR").situacao).toBe("nao_existe");
    expect(situacaoDoTemplateNaMeta([], "os", "pt_BR").situacao).toBe("nao_existe");
    expect(situacaoDoTemplateNaMeta([], "", "pt_BR").situacao).toBe("nao_existe");
  });

  /*
   * É literalmente o que o 132001 diz: "does not exist in pt_BR". O template em
   * outro idioma não serve para o envio configurado, mas o detalhe diz onde ele
   * está — para ninguém criar um terceiro.
   */
  it("existindo só em outro idioma, é 'não existe' e o detalhe diz o idioma", () => {
    const r = situacaoDoTemplateNaMeta(
      [{ name: "os", status: "APPROVED", language: "en_US", components: [doc] }],
      "os",
      "pt_BR"
    );
    expect(r.situacao).toBe("nao_existe");
    expect(r.detalhe).toContain("en_US");
  });

  it("o mesmo nome em dois idiomas: decide o idioma configurado", () => {
    const lista = [
      { name: "os", status: "REJECTED", language: "en_US", components: [doc] },
      { name: "os", status: "PENDING", language: "pt_BR", components: [doc] }
    ];
    expect(situacaoDoTemplateNaMeta(lista, "os", "pt_BR").situacao).toBe("em_analise");
    expect(situacaoDoTemplateNaMeta(lista, "os", "en_US").situacao).toBe("reprovado");
  });

  it("compara o nome sem diferenciar maiúscula", () => {
    expect(
      situacaoDoTemplateNaMeta(
        [{ name: "Ordem_De_Servico", status: "PENDING", language: "pt_BR" }],
        "ordem_de_servico",
        "pt_BR"
      ).situacao
    ).toBe("em_analise");
  });
});
