import {
  celularParaCadastro,
  ehDoCliente,
  grafiasDoTelefone,
  osParaOAgente
} from "../gestaoClick";

describe("grafiasDoTelefone", () => {
  it("celular com o 9: as formas formatadas, com e sem o 9", () => {
    expect(grafiasDoTelefone("5596991949455")).toEqual([
      "(96) 9 9194-9455",
      "(96) 99194-9455",
      "(96) 9194-9455",
      "96991949455"
    ]);
  });

  it("celular gravado sem o 9 também gera a forma com o 9", () => {
    expect(grafiasDoTelefone("559691949455")[0]).toBe("(96) 9 9194-9455");
  });

  it("fixo não ganha 9", () => {
    expect(grafiasDoTelefone("551125333532")).toEqual(["(11) 2533-3532"]);
  });

  it("IGSID, grupo ou número curto não geram busca", () => {
    expect(grafiasDoTelefone("17841449794283839")).toEqual([]);
    expect(grafiasDoTelefone("91949455")).toEqual([]);
    expect(grafiasDoTelefone("")).toEqual([]);
  });

  it("o celular do cadastro é a forma com espaço", () => {
    expect(celularParaCadastro("5596991949455")).toBe("(96) 9 9194-9455");
    expect(celularParaCadastro("abc")).toBeNull();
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
    data: "2020-01-24",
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
      valorTotal: 850.99
    });
  });

  it("não deixa sair custo, recado interno, laudo nem nomes", () => {
    const texto = JSON.stringify(osParaOAgente(os));
    expect(texto).not.toMatch(/700\.62|chato|placa ok|Otávio|João/);
  });
});
