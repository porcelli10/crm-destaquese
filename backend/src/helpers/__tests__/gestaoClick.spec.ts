import {
  celularParaCadastro,
  ehDoCliente,
  grafiasDoTelefone,
  osParaOAgente
} from "../gestaoClick";

describe("grafiasDoTelefone", () => {
  it("celular: DDD + número, com e sem o 9, nunca com o 55", () => {
    expect(grafiasDoTelefone("5511995219399")).toEqual([
      "11995219399",
      "1195219399"
    ]);
  });

  it("celular gravado sem o 9 também gera a forma com o 9", () => {
    expect(grafiasDoTelefone("551195219399")[0]).toBe("11995219399");
  });

  it("fixo não ganha 9", () => {
    expect(grafiasDoTelefone("551125333532")).toEqual(["1125333532"]);
  });

  it("IGSID, grupo ou número curto não geram busca", () => {
    expect(grafiasDoTelefone("17841449794283839")).toEqual([]);
    expect(grafiasDoTelefone("91949455")).toEqual([]);
    expect(grafiasDoTelefone("")).toEqual([]);
  });

  it("o celular do cadastro segue o formato da loja", () => {
    expect(celularParaCadastro("5511995219399")).toBe("(11)99521-9399");
    expect(celularParaCadastro("abc")).toBeNull();
  });
});

describe("grafiasDoTelefone — DDD inválido", () => {
  it("DDD com zero não é celular (telefone falso do simulador virou O.S. real em 23/10)", () => {
    expect(grafiasDoTelefone("5500236429059")).toEqual([]);
    expect(grafiasDoTelefone("5510987654321")).toEqual([]);
    expect(celularParaCadastro("5500236429059")).toBeNull();
  });
});

describe("ehDoCliente", () => {
  const cliente = {
    celular: "(96) 9 9194-9455",
    telefone: "(11) 3522-8899",
    contatos: [{ contato: { contato: "contato@x.com" } }]
  };

  it("casa pelo celular, com ou sem o 9º dígito", () => {
    expect(ehDoCliente(cliente, "5596991949455")).toBe(true);
    expect(ehDoCliente(cliente, "559691949455")).toBe(true);
  });

  it("casa pelo telefone fixo", () => {
    expect(ehDoCliente(cliente, "551135228899")).toBe(true);
  });

  it("não casa com outro número, nem com e-mail nos contatos", () => {
    expect(ehDoCliente(cliente, "5596991940000")).toBe(false);
    expect(ehDoCliente(null, "5596991949455")).toBe(false);
  });
});

describe("osParaOAgente", () => {
  const os = {
    id: "520",
    codigo: "1021",
    cliente_id: "9",
    nome_cliente: "Otávio",
    nome_tecnico: "João",
    data_entrada: "2020-01-24",
    data_saida: "2020-02-01",
    previsao_entrega: "2020-01-30",
    nome_situacao: "Execução",
    valor_total: "850.99",
    valor_custo: "700.62",
    observacoes_interna: "cliente chato",
    equipamentos: [
      {
        equipamento: {
          equipamento: "Celular",
          marca: "Samsung",
          modelo: "A03",
          defeitos: "Tela quebrada",
          laudo: "placa ok"
        }
      }
    ]
  };

  it("monta por inclusão, com o código como número da O.S.", () => {
    expect(osParaOAgente(os)).toEqual({
      numero: 1021,
      status: "Execução",
      equipamento: "Celular Samsung A03",
      problema: "Tela quebrada",
      aberturaEm: "2020-01-24",
      prazoEm: "2020-01-30",
      conclusaoEm: null,
      valorTotal: 850.99,
      link: null
    });
  });

  it("nunca diz que concluiu pela data_saida (vem igual à entrada na conta real)", () => {
    expect(osParaOAgente({ ...os, data_entrada: "2026-11-05", data_saida: "2026-11-05" }).conclusaoEm).toBeNull();
  });

  it("não deixa sair custo, recado interno, laudo nem nomes", () => {
    const texto = JSON.stringify(osParaOAgente(os));
    expect(texto).not.toMatch(/700\.62|chato|placa ok|Otávio|João/);
  });
});
