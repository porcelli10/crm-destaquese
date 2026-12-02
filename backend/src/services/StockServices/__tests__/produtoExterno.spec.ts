import {
  camposReconhecidos,
  chaveNormalizada,
  nomeComVariacoes,
  normalizarProdutoExterno,
  paraNumero,
  saldoPorUnidade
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

  it("ignora a unidade entre parênteses no título", () => {
    expect(chaveNormalizada("Preço (R$)")).toBe("preco");
    expect(chaveNormalizada("Custo (R$)")).toBe("custo");
  });
});

describe("a planilha real da Oficial TI", () => {
  it("lê preço e custo de 'Preço (R$)' e 'Custo (R$)', e Modelo como nome", () => {
    const item = normalizarProdutoExterno({
      MODELO: "Apple iPhone – X",
      Qualidade: "Original",
      Aro: "Com aro",
      "Custo (R$)": "150,00",
      "Preço (R$)": "R$ 280,00",
      Código: "001"
    });
    expect(item.codigo).toBe("001");
    expect(item.nome).toBe("Apple iPhone – X");
    expect(item.precoCusto).toBe(150);
    expect(item.precoVenda).toBe(280);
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

  it("lê milhar sem centavos quando vem com R$ (Km Multi, 2026-12-01)", () => {
    expect(paraNumero("R$ 1.100")).toBe(1100);
    expect(paraNumero("R$ 3.000")).toBe(3000);
    expect(paraNumero("R$ 389")).toBe(389);
    expect(paraNumero("1.234.567")).toBe(1234567);
  });

  it("sem R$, um ponto só continua decimal (API em inglês)", () => {
    expect(paraNumero("1.500")).toBe(1.5);
    expect(paraNumero("29.90")).toBe(29.9);
  });
});

describe("coluna de preço com complemento (Km Multi, 2026-12-02)", () => {
  it("lê VALOR PIX como preço de venda", () => {
    const item = normalizarProdutoExterno({
      "CÓDIGO": "158",
      PRODUTO: "TELA Galaxy A54 5G",
      "VALOR PIX": "R$ 549"
    });
    expect(item.codigo).toBe("158");
    expect(item.nome).toBe("TELA Galaxy A54 5G");
    expect(item.precoVenda).toBe(549);
    expect(camposReconhecidos({ PRODUTO: "x", "VALOR PIX": "1" }).precoVenda).toBe(
      "valor_pix"
    );
  });

  it("lê Preço à vista e Valor final", () => {
    expect(normalizarProdutoExterno({ "Preço à vista": "10" }).precoVenda).toBe(10);
    expect(normalizarProdutoExterno({ "Valor final": "R$ 1.200" }).precoVenda).toBe(1200);
  });

  it("nome exato vence o complemento", () => {
    expect(
      normalizarProdutoExterno({ "Valor Pix": "90", "Preço": "100" }).precoVenda
    ).toBe(100);
  });

  it("frete, desconto e custo não são preço de venda", () => {
    expect(normalizarProdutoExterno({ "Valor frete": "15" }).precoVenda).toBeNull();
    expect(normalizarProdutoExterno({ "Valor desconto": "5" }).precoVenda).toBeNull();
    expect(normalizarProdutoExterno({ "Valor custo": "50" }).precoVenda).toBeNull();
  });
});

/*
 * O payload REAL do Minha Loja Conectada, copiado da resposta da instalação da
 * Tupã em 2026-08-18 (`/api/v1/produtos?per_page=2`, primeiro item).
 *
 * Este é o teste que faltava: a primeira sincronização em produção processou
 * 5.059 itens e contou os 5.059 como "sem quantidade", porque o campo se chama
 * `qtde_disponivel` e não estava na lista de nomes. Nada foi zerado (o `null`
 * fez o que devia), mas o saldo também não foi corrigido.
 *
 * Repare nos três nomes que não são os "óbvios": `qtde_disponivel`,
 * `cod_barra` (singular) e `medida`. Se alguém enxugar a lista de aliases por
 * achá-la redundante, este teste é o que quebra.
 */
const PRODUTO_REAL_MLC = {
  id: 1,
  referencia: "000001",
  cod_barra: "",
  descricao: "Conector de Carga Tablet Tab E Samsung J",
  descricaoCompleta: "",
  marca: "Diversos",
  categoria: "Conector de Carga",
  medida: "UN",
  preco_venda: "5.00",
  qtde_disponivel: 0,
  estoque_minimo: 0,
  garantia: 0,
  peso: "0.00",
  altura: "0.00",
  largura: "0.00",
  comprimento: "0.00",
  imagem: "",
  variacoes: []
};

describe("o payload real do Minha Loja Conectada", () => {
  it("reconhece a quantidade em `qtde_disponivel`", () => {
    const item = normalizarProdutoExterno(PRODUTO_REAL_MLC);

    // ZERO, e não null: é a diferença entre "acabou" e "não sei".
    expect(item.quantidade).toBe(0);
    expect(camposReconhecidos(PRODUTO_REAL_MLC).quantidade).toBe(
      "qtde_disponivel"
    );
  });

  it("reconhece um produto COM saldo", () => {
    const item = normalizarProdutoExterno({
      ...PRODUTO_REAL_MLC,
      qtde_disponivel: 12
    });
    expect(item.quantidade).toBe(12);
  });

  it("traduz o resto dos campos", () => {
    const item = normalizarProdutoExterno(PRODUTO_REAL_MLC);

    expect(item.codigo).toBe("000001");
    expect(item.nome).toBe("Conector de Carga Tablet Tab E Samsung J");
    expect(item.precoVenda).toBe(5);
    expect(item.categoria).toBe("Conector de Carga");
    expect(item.marca).toBe("Diversos");
    expect(item.unidade).toBe("UN");
    expect(item.estoqueMinimo).toBe(0);
  });

  it("`descricaoCompleta` vazia não rouba o lugar de `descricao`", () => {
    // As duas normalizam para chaves distintas, e a vazia é ignorada — senão
    // 5.059 produtos entrariam sem nome.
    expect(normalizarProdutoExterno(PRODUTO_REAL_MLC).nome).not.toBe("");
  });

  it("`estoque_minimo` NÃO é confundido com a quantidade", () => {
    /*
     * O alias `estoque` existe na lista, e a comparação é por chave INTEIRA —
     * não por pedaço. Se fosse por substring, o mínimo viraria o saldo e todo
     * produto ficaria com o estoque do alerta.
     */
    const item = normalizarProdutoExterno({
      referencia: "1",
      descricao: "X",
      estoque_minimo: 5
    });
    expect(item.quantidade).toBeNull();
    expect(item.estoqueMinimo).toBe(5);
  });

  it("o preço vem como string com ponto decimal", () => {
    // Confirmado nos 5.059: nenhum preço usa vírgula nesta API.
    expect(normalizarProdutoExterno({ preco_venda: "1234.56" }).precoVenda).toBe(
      1234.56
    );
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

describe("saldoPorUnidade (endpoint de DETALHE)", () => {
  /* A resposta real de `/api/v1/produto/?ref=000070`, 2026-08-18. */
  const DETALHE = {
    referencia: "000070",
    descricao: "PLACA DE CARGA NOTE 8 (183)",
    medida: "UN",
    preco_venda: "25.00",
    disponivel: 3,
    disponivel_outras_unidades: 8,
    disponibilidade: [{ unidade: "Tigre Cell", qtde: 8 }],
    estoque_minimo: 0
  };

  it("separa o local do das outras unidades", () => {
    const s = saldoPorUnidade(DETALHE);

    expect(s.local).toBe(3);
    expect(s.outras).toBe(8);
    expect(s.detalhe).toEqual([{ unidade: "Tigre Cell", quantidade: 8 }]);
  });

  it("no detalhe o saldo local se chama `disponivel`, não `qtde_disponivel`", () => {
    /*
     * São dois nomes para a mesma coisa na mesma API — listagem e detalhe. E
     * `disponivel_outras_unidades` NÃO pode ser confundido com `disponivel`:
     * a comparação é por chave inteira.
     */
    expect(saldoPorUnidade({ disponivel: 4 }).local).toBe(4);
    expect(saldoPorUnidade({ disponivel_outras_unidades: 9 }).local).toBeNull();
  });

  it("usa o total informado, não a soma da lista", () => {
    /*
     * Somar a lista daria o mesmo número hoje. Se a API um dia omitir uma
     * unidade (permissão, filial inativa), a soma mentiria para baixo em
     * silêncio — e "não tem em outra unidade" é uma afirmação cara.
     */
    const s = saldoPorUnidade({
      disponivel: 1,
      disponivel_outras_unidades: 10,
      disponibilidade: [{ unidade: "Tigre Cell", qtde: 4 }]
    });

    expect(s.outras).toBe(10);
  });

  it("sem o total informado, a soma da lista é o melhor palpite", () => {
    const s = saldoPorUnidade({
      disponivel: 1,
      disponibilidade: [
        { unidade: "A", qtde: 2 },
        { unidade: "B", qtde: 3 }
      ]
    });

    expect(s.outras).toBe(5);
  });

  it("sem informação nenhuma, `outras` é null e não zero", () => {
    // Zero afirmaria que não existe peça em outra unidade sem nunca ter
    // perguntado.
    expect(saldoPorUnidade({ disponivel: 1 }).outras).toBeNull();
    expect(saldoPorUnidade({}).outras).toBeNull();
  });

  it("zero informado é uma afirmação e continua zero", () => {
    expect(saldoPorUnidade({ disponivel_outras_unidades: 0 }).outras).toBe(0);
  });

  it("unidade sem nome não vira `[object Object]` na tela", () => {
    const s = saldoPorUnidade({
      disponivel_outras_unidades: 2,
      disponibilidade: [{ qtde: 2 }]
    });

    expect(s.detalhe).toEqual([{ unidade: "outra unidade", quantidade: 2 }]);
  });

  it("linha zerada não entra no detalhe", () => {
    const s = saldoPorUnidade({
      disponivel_outras_unidades: 3,
      disponibilidade: [
        { unidade: "A", qtde: 0 },
        { unidade: "B", qtde: 3 }
      ]
    });

    expect(s.detalhe).toEqual([{ unidade: "B", quantidade: 3 }]);
  });
});

describe("nomeComVariacoes (só planilha)", () => {
  it("acrescenta Qualidade e Aro ao nome", () => {
    expect(
      nomeComVariacoes(
        { Produto: "Motorola – E6 PLUS", Qualidade: "Nacional", Aro: "Com aro" },
        "Motorola – E6 PLUS"
      )
    ).toBe("Motorola – E6 PLUS - Nacional - Com aro");
  });

  it("ignora 'Não informada' e 'Não informado'", () => {
    expect(
      nomeComVariacoes(
        { Qualidade: "Não informada", Aro: "Não informado" },
        "Apple iPhone – X"
      )
    ).toBe("Apple iPhone – X");
    expect(
      nomeComVariacoes({ Qualidade: "OLED", Aro: "Não informado" }, "Apple iPhone – X")
    ).toBe("Apple iPhone – X - OLED");
  });

  it("sem as colunas, o nome não muda", () => {
    expect(nomeComVariacoes({ Produto: "Tela" }, "Tela")).toBe("Tela");
  });
});
