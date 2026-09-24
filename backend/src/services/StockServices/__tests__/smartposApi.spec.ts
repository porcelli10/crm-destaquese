import {
  codigoDoProdutoSmartpos,
  motivoDoErroSmartpos,
  paraProdutoExternoSmartpos,
  quantidadeDoProdutoSmartpos
} from "../smartposApi";

// O item de exemplo da própria doc (GET /products), enxugado.
const exemploDaDoc = () => ({
  id: 424797,
  alphaCode: "9",
  name: "Produto com variação e 2 modificadores obrigatórios",
  sellValue: 1000.0,
  costValue: 500.0,
  eanCode: "123456789",
  minimumStock: 0.0,
  noStock: false,
  isHidden: false,
  isArchived: false,
  hasVariant: true,
  category: { description: "Produto com Variação" },
  unit: { description: "teste", symbol: "te" },
  supplier: { fantasyName: "supplier Fantasia" },
  variants: [
    {
      id: "cd6a9bc0",
      name: "Teste 11111",
      deleted: false,
      sku: "",
      noStock: false
    }
  ]
});

describe("tradução do produto da SmartPOS", () => {
  it("lê os campos que a doc mostra", () => {
    const p = paraProdutoExternoSmartpos(exemploDaDoc());

    expect(p).toEqual({
      codigo: "9",
      nome: "Produto com variação e 2 modificadores obrigatórios",
      quantidade: null,
      precoVenda: 1000,
      precoCusto: 500,
      categoria: "Produto com Variação",
      marca: null,
      unidade: "te",
      codigoBarras: "123456789",
      estoqueMinimo: 0,
      ativo: true
    });
  });

  /*
   * A doc não traz saldo. `null` é o que faz o núcleo NÃO tocar no estoque;
   * um zero aqui zeraria o catálogo inteiro sem erro nenhum.
   */
  it("sem campo de saldo, a quantidade é null — nunca zero", () => {
    expect(quantidadeDoProdutoSmartpos(exemploDaDoc())).toBeNull();
  });

  it("noStock: true é 'não controla estoque', e não 'acabou'", () => {
    const bruto = { ...exemploDaDoc(), noStock: true, stock: 0 };
    expect(quantidadeDoProdutoSmartpos(bruto)).toBeNull();
  });

  it("se o saldo vier num nome provável, ele é lido", () => {
    expect(quantidadeDoProdutoSmartpos({ ...exemploDaDoc(), stock: 7 })).toBe(7);
    expect(
      quantidadeDoProdutoSmartpos({ ...exemploDaDoc(), currentStock: "3" })
    ).toBe(3);
    expect(
      quantidadeDoProdutoSmartpos({ ...exemploDaDoc(), stock: { quantity: 4 } })
    ).toBe(4);
  });

  it("soma as variantes vivas só quando TODAS têm saldo", () => {
    const base = exemploDaDoc();
    const com = {
      ...base,
      variants: [
        { deleted: false, stock: 2 },
        { deleted: false, stock: 5 },
        { deleted: true, stock: 100 }
      ]
    };
    expect(quantidadeDoProdutoSmartpos(com)).toBe(7);

    const metade = {
      ...base,
      variants: [{ deleted: false, stock: 2 }, { deleted: false }]
    };
    expect(quantidadeDoProdutoSmartpos(metade)).toBeNull();
  });

  it("sem alphaCode, o código é o id com prefixo — nunca o EAN", () => {
    expect(codigoDoProdutoSmartpos({ id: 55, alphaCode: " ", eanCode: "789" })).toBe(
      "smartpos-55"
    );
    expect(codigoDoProdutoSmartpos({})).toBe("");
  });

  it("arquivado vira inativo; oculto continua ativo", () => {
    expect(
      paraProdutoExternoSmartpos({ ...exemploDaDoc(), isArchived: true }).ativo
    ).toBe(false);
    expect(
      paraProdutoExternoSmartpos({ ...exemploDaDoc(), isHidden: true }).ativo
    ).toBe(true);
  });
});

describe("motivo do erro", () => {
  it("401 fala da chave, não de 'status code'", () => {
    expect(motivoDoErroSmartpos({ response: { status: 401 } })).toMatch(/chave/);
  });

  it("repassa o `detalhe` que a SmartPOS manda", () => {
    expect(
      motivoDoErroSmartpos({
        response: { status: 400, data: { codigo: "MO-7", detalhe: "The max range is 120 days" } }
      })
    ).toBe("SmartPOS: The max range is 120 days");
  });
});
