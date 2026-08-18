import {
  camposReconhecidos,
  chaveNormalizada,
  normalizarProdutoExterno,
  paraNumero
} from "../produtoExterno";

describe("chaveNormalizada", () => {
  it("junta as grafias que o lojista usa numa chave só", () => {
    ["Qtde. Estoque", "QTDE_ESTOQUE", "qtdeEstoque", "Qtde  Estoque"].forEach(
      variante => {
        expect(chaveNormalizada(variante)).toBe("qtde_estoque");
      }
    );
  });

  it("tira acento, porque metade das planilhas escreve sem", () => {
    expect(chaveNormalizada("Preço")).toBe("preco");
    expect(chaveNormalizada("Descrição")).toBe("descricao");
  });

  it("quebra camelCase ANTES de baixar a caixa", () => {
    // Sem isso `precoVenda` viraria `precovenda` e não casaria com a coluna
    // "Preço Venda" da planilha.
    expect(chaveNormalizada("precoVenda")).toBe("preco_venda");
  });
});

describe("paraNumero", () => {
  it("lê o formato brasileiro sem dividir o preço por mil", () => {
    // O erro que isto evita: "1.234,56" virar 1.234 — gravado sem erro nenhum.
    expect(paraNumero("1.234,56")).toBe(1234.56);
    expect(paraNumero("R$ 1.234,56")).toBe(1234.56);
  });

  it("lê o formato com ponto decimal", () => {
    expect(paraNumero("1234.56")).toBe(1234.56);
    expect(paraNumero(1234.56)).toBe(1234.56);
  });

  it("devolve null para vazio, nunca zero", () => {
    // `Number("")` é 0, e "não informado" viraria "acabou o estoque".
    expect(paraNumero("")).toBeNull();
    expect(paraNumero(null)).toBeNull();
    expect(paraNumero(undefined)).toBeNull();
    expect(paraNumero("--")).toBeNull();
  });

  it("aceita o zero de verdade", () => {
    expect(paraNumero(0)).toBe(0);
    expect(paraNumero("0")).toBe(0);
  });
});

describe("normalizarProdutoExterno", () => {
  it("traduz o formato que a doc do Minha Loja Conectada sugere", () => {
    const item = normalizarProdutoExterno({
      ref: "5556711",
      descricao: "TELA IPHONE 11 ORIGINAL",
      qtde: 7,
      preco: "389,90",
      categoria: { id: 3, nome: "TELAS" }
    });

    expect(item.codigo).toBe("5556711");
    expect(item.nome).toBe("TELA IPHONE 11 ORIGINAL");
    expect(item.quantidade).toBe(7);
    expect(item.precoVenda).toBe(389.9);
    // Objeto aninhado não pode virar "[object Object]" no cadastro.
    expect(item.categoria).toBe("TELAS");
  });

  it("traduz a planilha que o lojista exporta", () => {
    const item = normalizarProdutoExterno({
      "Código": "ABC-1",
      "Descrição": "CAPA SILICONE",
      "Quantidade": "12",
      "Preço Venda": "R$ 29,90",
      "Custo": "10,00"
    });

    expect(item.codigo).toBe("ABC-1");
    expect(item.nome).toBe("CAPA SILICONE");
    expect(item.quantidade).toBe(12);
    expect(item.precoVenda).toBe(29.9);
    expect(item.precoCusto).toBe(10);
  });

  it("quantidade ausente é null, e não zero", () => {
    // É o que impede a sincronização de zerar o estoque inteiro quando o
    // campo tiver outro nome — o saldo simplesmente não é tocado.
    const item = normalizarProdutoExterno({ ref: "1", descricao: "X" });
    expect(item.quantidade).toBeNull();
  });

  it("quantidade zero continua sendo zero", () => {
    const item = normalizarProdutoExterno({ ref: "1", descricao: "X", qtde: 0 });
    expect(item.quantidade).toBe(0);
  });

  it("ativo entende 1/0, S/N e as palavras", () => {
    expect(normalizarProdutoExterno({ ativo: 1 }).ativo).toBe(true);
    expect(normalizarProdutoExterno({ ativo: "S" }).ativo).toBe(true);
    expect(normalizarProdutoExterno({ situacao: "Inativo" }).ativo).toBe(false);
    // Nada reconhecido é "a origem não disse", não "está inativo".
    expect(normalizarProdutoExterno({ ativo: "talvez" }).ativo).toBeNull();
    expect(normalizarProdutoExterno({}).ativo).toBeNull();
  });

  it("o primeiro alias vence, na ordem declarada", () => {
    const item = normalizarProdutoExterno({
      ref: "REF",
      codigo: "COD",
      produto_id: "999"
    });
    expect(item.codigo).toBe("REF");
  });
});

describe("camposReconhecidos", () => {
  it("diz qual coluna casou com cada campo", () => {
    const mapa = camposReconhecidos({
      ref: "1",
      descricao: "X",
      estoque: 5
    });

    expect(mapa.codigo).toBe("ref");
    expect(mapa.nome).toBe("descricao");
    expect(mapa.quantidade).toBe("estoque");
  });

  it("aponta o que NÃO foi reconhecido", () => {
    // É esta linha que a tela do "Testar" mostra: sem ela, "o saldo ficou
    // zero" não teria diagnóstico sem abrir log de container.
    const mapa = camposReconhecidos({ ref: "1", descricao: "X" });
    expect(mapa.quantidade).toBeNull();
    expect(mapa.precoVenda).toBeNull();
  });
});
