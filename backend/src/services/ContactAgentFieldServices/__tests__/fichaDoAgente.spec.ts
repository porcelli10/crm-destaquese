/*
 * As regras da ficha do cliente — a segunda memória.
 *
 * O que se testa aqui é o que separa uma ficha legível de um monte de campos
 * parecidos: quem pode criar campo (só a empresa, nunca o modelo), o que conta
 * como "o mesmo campo" e o que acontece com o que sai da lista.
 */
import {
  CAMPOS_SUGERIDOS,
  TAMANHO_MAXIMO_DO_VALOR,
  chaveDeCampo,
  fichaParaOAgente,
  lerListaDeCampos,
  montarFicha,
  normalizarListaDeCampos,
  normalizarNomeDeCampo,
  normalizarValorDeCampo,
  triarCamposDoAgente
} from "../fichaDoAgente";

describe("chaveDeCampo", () => {
  it("ignora maiúscula e espaço", () => {
    expect(chaveDeCampo("  Forma   de Pagamento ")).toBe("forma de pagamento");
    expect(chaveDeCampo("ENDEREÇO")).toBe(chaveDeCampo("endereço"));
  });

  it("o ACENTO conta — são campos diferentes na tela", () => {
    // Mesma régua do modelo de pipeline do Kanban: juntar os dois faria o
    // agente escrever num campo que o usuário não está vendo.
    expect(chaveDeCampo("Endereco")).not.toBe(chaveDeCampo("Endereço"));
  });
});

describe("normalizarValorDeCampo", () => {
  it("preserva a quebra de linha (endereço com complemento)", () => {
    expect(normalizarValorDeCampo("Rua X, 20\nFundos")).toBe(
      "Rua X, 20\nFundos"
    );
  });

  it("corta o valor comprido em vez de recusar", () => {
    const gigante = "a".repeat(TAMANHO_MAXIMO_DO_VALOR + 500);
    expect(normalizarValorDeCampo(gigante)).toHaveLength(
      TAMANHO_MAXIMO_DO_VALOR
    );
  });

  it("nulo e indefinido viram string vazia, nunca 'null' escrito", () => {
    expect(normalizarValorDeCampo(null)).toBe("");
    expect(normalizarValorDeCampo(undefined)).toBe("");
  });
});

describe("lerListaDeCampos", () => {
  it("sem configuração, usa os sugeridos", () => {
    expect(lerListaDeCampos(null)).toEqual(CAMPOS_SUGERIDOS);
    expect(lerListaDeCampos("")).toEqual(CAMPOS_SUGERIDOS);
  });

  it("JSON estragado cai nos sugeridos em vez de lançar", () => {
    // Lançar aqui deixaria a gaveta sem ficha nenhuma, e o sintoma ("sumiu a
    // ficha de todo mundo") não apontaria para a configuração.
    expect(lerListaDeCampos("{isso não é json")).toEqual(CAMPOS_SUGERIDOS);
    expect(lerListaDeCampos('{"a":1}')).toEqual(CAMPOS_SUGERIDOS);
  });

  it("lê a lista da empresa", () => {
    expect(lerListaDeCampos('["CNPJ","Transportadora"]')).toEqual([
      "CNPJ",
      "Transportadora"
    ]);
  });
});

describe("normalizarListaDeCampos", () => {
  it("tira vazio, repetido e espaço duplicado, e preserva a ORDEM", () => {
    expect(
      normalizarListaDeCampos(["  Nome ", "", "endereço", "Endereço", "Nome"])
    ).toEqual(["Nome", "endereço"]);
  });
});

describe("triarCamposDoAgente", () => {
  const lista = ["Nome", "Endereço", "Forma de pagamento"];

  it("aceita só o que a empresa cadastrou", () => {
    const { aceitos, ignorados } = triarCamposDoAgente(
      { Endereço: "Rua X, 20", "Cor favorita": "azul" },
      lista
    );
    expect(aceitos).toEqual([{ name: "Endereço", value: "Rua X, 20" }]);
    expect(ignorados).toEqual(["Cor favorita"]);
  });

  it("grava com a grafia da LISTA, não com a que o agente mandou", () => {
    // Sem isto, "endereco" viraria uma segunda linha e o `pinned` do "Endereço"
    // que a equipe fixou não casaria mais com ela.
    const { aceitos } = triarCamposDoAgente({ "  ENDEREÇO ": "Rua X" }, lista);
    expect(aceitos).toEqual([{ name: "Endereço", value: "Rua X" }]);
  });

  it("aceita também o formato de lista", () => {
    const { aceitos } = triarCamposDoAgente(
      [{ name: "Nome", value: "Marcos" }],
      lista
    );
    expect(aceitos).toEqual([{ name: "Nome", value: "Marcos" }]);
  });

  it("campo repetido no corpo: vale o primeiro", () => {
    // Aceitar os dois faria o resultado depender da ordem das chaves do JSON.
    const { aceitos } = triarCamposDoAgente(
      [
        { name: "Nome", value: "Marcos" },
        { name: "nome", value: "Marquinhos" }
      ],
      lista
    );
    expect(aceitos).toEqual([{ name: "Nome", value: "Marcos" }]);
  });
});

describe("montarFicha", () => {
  const lista = ["Nome", "Endereço"];

  it("devolve na ordem da lista, com os vazios", () => {
    expect(montarFicha(lista, [{ name: "Endereço", value: "Rua X", pinned: true }]))
      .toEqual([
        { name: "Nome", value: "", pinned: false },
        { name: "Endereço", value: "Rua X", pinned: true }
      ]);
  });

  it("campo tirado da lista NÃO some — vai para o fim", () => {
    // Apagá-lo da vista destruiria o que uma pessoa digitou por causa de uma
    // edição na configuração, sem aviso nenhum.
    const ficha = montarFicha(lista, [
      { name: "CNPJ", value: "12.345.678/0001-90", pinned: true }
    ]);
    expect(ficha[ficha.length - 1]).toEqual({
      name: "CNPJ",
      value: "12.345.678/0001-90",
      pinned: true
    });
  });
});

describe("fichaParaOAgente", () => {
  it("manda só o que tem valor", () => {
    // "Endereço: " vazio ensinaria o modelo que a informação existe e está em
    // branco, quando o certo é ele perguntar.
    expect(
      fichaParaOAgente([
        { name: "Nome", value: "", pinned: false },
        { name: "Endereço", value: " Rua X ", pinned: true }
      ])
    ).toEqual([{ campo: "Endereço", valor: "Rua X", travado: true }]);
  });
});

describe("normalizarNomeDeCampo", () => {
  it("achata espaço", () => {
    expect(normalizarNomeDeCampo("  Aparelho  /  modelo ")).toBe(
      "Aparelho / modelo"
    );
  });
});
