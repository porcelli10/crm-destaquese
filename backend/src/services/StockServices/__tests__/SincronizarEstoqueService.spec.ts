jest.mock("../../../models/Product", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../MoveStockService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../ProductServices", () => ({
  __esModule: true,
  createProduct: jest.fn()
}));
jest.mock("../RemoverProdutosService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import Product from "../../../models/Product";
import MoveStockService from "../MoveStockService";
import { createProduct } from "../ProductServices";
import RemoverProdutosService from "../RemoverProdutosService";
import SincronizarEstoqueService from "../SincronizarEstoqueService";
import { ProdutoExterno } from "../produtoExterno";

const mock = (fn: any) => fn as jest.Mock;

const COMPANY = 18;

const externo = (parcial: Partial<ProdutoExterno>): ProdutoExterno => ({
  codigo: "",
  nome: "",
  quantidade: null,
  precoVenda: null,
  precoCusto: null,
  categoria: null,
  marca: null,
  unidade: null,
  codigoBarras: null,
  estoqueMinimo: null,
  ativo: null,
  ...parcial
});

/** Produto já no catálogo, com o `update` espionável. */
const existente = (parcial: any) => ({
  id: 1,
  sku: "A1",
  name: "TELA A11",
  stock: 10,
  salePrice: 100,
  costPrice: 50,
  type: "peca",
  update: jest.fn(),
  ...parcial
});

/**
 * Um catálogo de `n` produtos, códigos A1..An.
 *
 * A remoção só age quando os ausentes são no máximo 20% do catálogo, então
 * testá-la exige um catálogo com tamanho — com 2 produtos e 1 sumido a trava
 * de proporção dispara, e é isso que o teste de segurança abaixo prova.
 */
const catalogoDe = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    existente({ id: i + 1, sku: `A${i + 1}`, name: `PECA ${i + 1}` })
  );

beforeEach(() => {
  jest.clearAllMocks();
  mock(Product.findAll).mockResolvedValue([]);
  mock(RemoverProdutosService).mockResolvedValue({
    apagados: 1,
    bloqueados: [],
    naoEncontrados: 0
  });
  mock(MoveStockService).mockResolvedValue({ ok: true, movement: { id: 1 } });
  mock(createProduct).mockImplementation(async (dados: any) => ({
    id: 99,
    ...dados,
    stock: 0,
    type: "peca"
  }));
});

describe("SincronizarEstoqueService", () => {
  it("cria o que não existe e ajusta o saldo do que criou", async () => {
    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "minhalojaconectada",
      itens: [externo({ codigo: "A1", nome: "TELA A11", quantidade: 5 })]
    });

    expect(resumo.criados).toBe(1);
    expect(mock(createProduct)).toHaveBeenCalledWith(
      expect.objectContaining({ sku: "A1", name: "TELA A11" }),
      COMPANY
    );
    expect(resumo.saldoAjustado).toBe(1);
  });

  it("o saldo entra como AJUSTE — nunca como entrada", async () => {
    /*
     * Entrada SOMA ao que já existe: cada rodada dobraria o saldo. Ajuste é
     * contagem física, que é exatamente o que a origem externa afirma.
     */
    mock(Product.findAll).mockResolvedValue([existente({ stock: 10 })]);

    await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "planilha",
      itens: [externo({ codigo: "A1", nome: "TELA A11", quantidade: 3 })]
    });

    expect(mock(MoveStockService)).toHaveBeenCalledWith(
      expect.objectContaining({ type: "ajuste", quantity: 3, productId: 1 })
    );
  });

  /*
   * A origem controla estoque negativo: 155 dos 5.059 itens da Tupã vieram
   * com `qtde_disponivel` abaixo de zero em 2026-08-19 — peça vendida sem
   * entrada registrada no sistema da loja.
   *
   * Sem `permitirNegativo`, cada um virava ERR_STOCK_QUANTITY_MUST_BE_POSITIVE
   * no relatório e ficava com saldo ZERO aqui: um número que a loja não tem.
   */
  it("saldo negativo da origem é espelhado, não recusado", async () => {
    mock(Product.findAll).mockResolvedValue([existente({ stock: 0 })]);

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "minhalojaconectada",
      itens: [externo({ codigo: "A1", nome: "TELA A11", quantidade: -2 })]
    });

    expect(mock(MoveStockService)).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "ajuste",
        quantity: -2,
        permitirNegativo: true
      })
    );
    expect(resumo.falhas).toHaveLength(0);
  });

  it("não conta como ajustado quando o saldo já batia", async () => {
    // Ajuste sem diferença não vira linha no razão: o serviço devolve `ok`
    // sem `movement`. A segunda rodada de uma sincronização correta mostra
    // zero — que é a resposta certa, e não "não fez nada".
    mock(Product.findAll).mockResolvedValue([existente({ stock: 7 })]);
    mock(MoveStockService).mockResolvedValue({ ok: true, saldoDepois: 7 });

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "planilha",
      itens: [externo({ codigo: "A1", nome: "TELA A11", quantidade: 7 })]
    });

    expect(resumo.saldoAjustado).toBe(0);
    expect(resumo.falhas).toHaveLength(0);
  });

  it("quantidade nula NÃO toca no saldo", async () => {
    /*
     * O caso que protege contra o pior erro possível: o campo de quantidade
     * ter outro nome na API. Sem isto, `null` viraria zero e a sincronização
     * zeraria o estoque inteiro da loja sem dar erro em lugar nenhum.
     */
    mock(Product.findAll).mockResolvedValue([existente({ stock: 10 })]);

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "minhalojaconectada",
      itens: [externo({ codigo: "A1", nome: "TELA A11", quantidade: null })]
    });

    expect(mock(MoveStockService)).not.toHaveBeenCalled();
    expect(resumo.semQuantidade).toBe(1);
  });

  it("pula item sem código em vez de criar produto repetido", async () => {
    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "planilha",
      itens: [externo({ codigo: "", nome: "SEM CÓDIGO", quantidade: 1 })]
    });

    expect(resumo.semCodigo).toBe(1);
    expect(mock(createProduct)).not.toHaveBeenCalled();
  });

  it("NUNCA sobrescreve o nome do produto que já existe", async () => {
    const produto = existente({ name: "TELA A11 (BOA)" });
    mock(Product.findAll).mockResolvedValue([produto]);

    await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "minhalojaconectada",
      itens: [
        externo({ codigo: "A1", nome: "FLEX P OWER E40", precoVenda: 120 })
      ]
    });

    expect(produto.update).toHaveBeenCalledWith({ salePrice: 120 });
    expect(produto.update.mock.calls[0][0]).not.toHaveProperty("name");
  });

  /*
   * O caso da Alfa (2026-09-15): os 274 conectores foram renomeados no Nex de
   * "C-C FLEX" para "DOCK CARGA", e a categoria de "CONECTOR DE CARGA" para
   * "DOCK CARGA". O CRM ficou com os dois nomes velhos e "dock" achava zero.
   */
  describe("com atualizarNomes, a origem manda no nome E na categoria", () => {
    it("renomeia e troca a categoria", async () => {
      const produto = existente({
        name: "C-C FLEX INFINIX 8I",
        category: "CONECTOR DE CARGA"
      });
      mock(Product.findAll).mockResolvedValue([produto]);

      await SincronizarEstoqueService({
        companyId: COMPANY,
        origem: "nex",
        atualizarNomes: true,
        atualizarPrecos: false,
        itens: [
          externo({
            codigo: "A1",
            nome: "DOCK CARGA INFINIX 8I",
            categoria: "DOCK CARGA"
          })
        ]
      });

      expect(produto.update).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "DOCK CARGA INFINIX 8I",
          category: "DOCK CARGA"
        })
      );
    });

    /*
     * Pego na simulação contra a produção: sem `category` na lista de
     * atributos, `alvo.category` vem undefined, toda categoria "difere" e a
     * rodada reescreveria os 2.443 produtos com categoria da Alfa.
     */
    it("carrega a categoria do banco — senão tudo pareceria mudado", async () => {
      await SincronizarEstoqueService({
        companyId: COMPANY,
        origem: "nex",
        atualizarNomes: true,
        itens: []
      });

      const opcoes = mock(Product.findAll).mock.calls[0][0];
      expect(opcoes.attributes).toEqual(expect.arrayContaining(["category"]));
    });

    it("categoria igual não conta como atualizado", async () => {
      const produto = existente({ name: "X", category: "TELA" });
      mock(Product.findAll).mockResolvedValue([produto]);

      const resumo = await SincronizarEstoqueService({
        companyId: COMPANY,
        origem: "nex",
        atualizarNomes: true,
        atualizarPrecos: false,
        itens: [externo({ codigo: "A1", nome: "X", categoria: "TELA" })]
      });

      expect(resumo.atualizados).toBe(0);
      expect(produto.update).not.toHaveBeenCalled();
    });

    it("categoria vazia na origem NÃO apaga a daqui", async () => {
      const produto = existente({ name: "X", category: "TELA" });
      mock(Product.findAll).mockResolvedValue([produto]);

      await SincronizarEstoqueService({
        companyId: COMPANY,
        origem: "nex",
        atualizarNomes: true,
        atualizarPrecos: false,
        itens: [externo({ codigo: "A1", nome: "X", categoria: null })]
      });

      expect(produto.update).not.toHaveBeenCalled();
    });

    it("sem a flag, a categoria fica como está", async () => {
      const produto = existente({ name: "X", category: "CONECTOR DE CARGA" });
      mock(Product.findAll).mockResolvedValue([produto]);

      await SincronizarEstoqueService({
        companyId: COMPANY,
        origem: "nex",
        atualizarPrecos: false,
        itens: [externo({ codigo: "A1", nome: "X", categoria: "DOCK CARGA" })]
      });

      expect(produto.update).not.toHaveBeenCalled();
    });
  });

  it("com atualizarPrecos desligado, o preço daqui fica de pé", async () => {
    const produto = existente({ salePrice: 100 });
    mock(Product.findAll).mockResolvedValue([produto]);

    await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "planilha",
      atualizarPrecos: false,
      itens: [externo({ codigo: "A1", nome: "X", precoVenda: 999 })]
    });

    expect(produto.update).not.toHaveBeenCalled();
  });

  it("preço igual não gera update — 100 e 100.00 são o mesmo preço", async () => {
    const produto = existente({ salePrice: "100.00" });
    mock(Product.findAll).mockResolvedValue([produto]);

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "planilha",
      itens: [externo({ codigo: "A1", nome: "X", precoVenda: 100 })]
    });

    expect(produto.update).not.toHaveBeenCalled();
    expect(resumo.atualizados).toBe(0);
  });

  /*
   * Decisão do Fabio em 2026-09-01: a origem é a verdade, e produto fora da
   * carga sai do catálogo. O caso real eram 7 peças descontinuadas na empresa
   * 33 (2.379 no catálogo, 2.372 na carga).
   */
  it("REMOVE do catálogo o que existe aqui e não veio na carga", async () => {
    const catalogo = catalogoDe(10);
    mock(Product.findAll).mockResolvedValue(catalogo);

    // Chegam 9 dos 10: o A10 saiu da origem.
    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "nex",
      itens: catalogo
        .slice(0, 9)
        .map(p => externo({ codigo: p.sku, nome: p.name, quantidade: 1 }))
    });

    expect(resumo.naoVieram).toBe(1);
    expect(resumo.removidos).toBe(1);
    expect(resumo.remocaoBloqueada).toBeNull();
    expect(mock(RemoverProdutosService)).toHaveBeenCalledWith({
      ids: [10],
      companyId: COMPANY
    });
  });

  /*
   * O número sozinho não é acionável, e a remoção não tem desfazer: o razão do
   * produto vai junto (`StockMovements` é CASCADE). A lista é a única chance de
   * o lojista ver o que saiu.
   */
  it("diz QUAIS não vieram, com código e nome", async () => {
    const catalogo = catalogoDe(10);
    mock(Product.findAll).mockResolvedValue(catalogo);

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "nex",
      itens: catalogo
        .slice(0, 9)
        .map(p => externo({ codigo: p.sku, nome: p.name, quantidade: 1 }))
    });

    expect(resumo.ausentes).toEqual([{ sku: "A10", name: "PECA 10" }]);
  });

  /*
   * A trava que a decisão NÃO removeu: um filtro errado ou uma página perdida
   * devolvem "faltou tudo", e a mesma regra apagaria o catálogo da loja. Uma
   * página do Nex são 500 itens — 21% de um catálogo de 2.379.
   */
  it("NÃO remove quando falta mais de 20% do catálogo", async () => {
    const catalogo = catalogoDe(10);
    mock(Product.findAll).mockResolvedValue(catalogo);

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "nex",
      itens: catalogo
        .slice(0, 5)
        .map(p => externo({ codigo: p.sku, nome: p.name, quantidade: 1 }))
    });

    expect(resumo.naoVieram).toBe(5);
    expect(resumo.removidos).toBe(0);
    expect(resumo.remocaoBloqueada).toMatch(/50%/);
    expect(mock(RemoverProdutosService)).not.toHaveBeenCalled();
  });

  /* Carga vazia é o "filtro errado" na forma mais pura: tudo fica ausente. */
  it("NÃO remove quando a carga veio vazia", async () => {
    mock(Product.findAll).mockResolvedValue(catalogoDe(10));

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "nex",
      itens: []
    });

    expect(resumo.naoVieram).toBe(10);
    expect(resumo.removidos).toBe(0);
    expect(resumo.remocaoBloqueada).toMatch(/vazia/);
    expect(mock(RemoverProdutosService)).not.toHaveBeenCalled();
  });

  it("simulação não remove nada", async () => {
    const catalogo = catalogoDe(10);
    mock(Product.findAll).mockResolvedValue(catalogo);

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "nex",
      simular: true,
      itens: catalogo
        .slice(0, 9)
        .map(p => externo({ codigo: p.sku, nome: p.name, quantidade: 1 }))
    });

    expect(resumo.naoVieram).toBe(1);
    expect(resumo.removidos).toBe(0);
    expect(mock(RemoverProdutosService)).not.toHaveBeenCalled();
  });

  /*
   * `PurchaseItems.productId` é CASCADE: apagar o produto tiraria a linha da
   * nota e o total da compra deixaria de bater com a soma dos itens. Quem
   * barra é o `RemoverProdutosService`, e o resumo precisa DIZER — senão o
   * lojista vê "não veio" e "não removido" sem saber por quê.
   */
  it("mostra o que ficou por estar em uma compra", async () => {
    const catalogo = catalogoDe(10);
    mock(Product.findAll).mockResolvedValue(catalogo);
    mock(RemoverProdutosService).mockResolvedValue({
      apagados: 0,
      bloqueados: [{ id: 10, name: "PECA 10", motivo: "em_compra" }],
      naoEncontrados: 0
    });

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "nex",
      itens: catalogo
        .slice(0, 9)
        .map(p => externo({ codigo: p.sku, nome: p.name, quantidade: 1 }))
    });

    expect(resumo.removidos).toBe(0);
    expect(resumo.emCompra).toEqual([{ sku: "A10", name: "PECA 10" }]);
  });

  /*
   * A planilha é um envio PARCIAL por natureza — vinte linhas para corrigir
   * preço. "Não veio" ali quer dizer "não estava no arquivo", não "não existe".
   * A trava de proporção barraria a maioria por acidente, mas uma planilha com
   * 90% do catálogo passaria e apagaria os outros 10%.
   */
  it("planilha NUNCA remove, mesmo cobrindo quase todo o catálogo", async () => {
    const catalogo = catalogoDe(10);
    mock(Product.findAll).mockResolvedValue(catalogo);

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "planilha",
      itens: catalogo
        .slice(0, 9)
        .map(p => externo({ codigo: p.sku, nome: p.name, quantidade: 1 }))
    });

    expect(resumo.naoVieram).toBe(1);
    expect(resumo.removidos).toBe(0);
    expect(resumo.remocaoBloqueada).toMatch(/planilha/);
    expect(mock(RemoverProdutosService)).not.toHaveBeenCalled();
  });

  /* Nada ausente não chama a remoção — nem para apagar zero produtos. */
  it("não chama a remoção quando a carga cobre o catálogo inteiro", async () => {
    const catalogo = catalogoDe(3);
    mock(Product.findAll).mockResolvedValue(catalogo);

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "nex",
      itens: catalogo.map(p =>
        externo({ codigo: p.sku, nome: p.name, quantidade: 1 })
      )
    });

    expect(resumo.naoVieram).toBe(0);
    expect(mock(RemoverProdutosService)).not.toHaveBeenCalled();
  });

  it("serviço não recebe movimento de saldo", async () => {
    const servico = existente({ type: "servico" });
    mock(Product.findAll).mockResolvedValue([servico]);

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "planilha",
      itens: [externo({ codigo: "A1", nome: "MÃO DE OBRA", quantidade: 5 })]
    });

    expect(mock(MoveStockService)).not.toHaveBeenCalled();
    expect(resumo.falhas).toHaveLength(0);
  });

  it("simular conta e não grava", async () => {
    mock(Product.findAll).mockResolvedValue([existente({ stock: 2 })]);

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "minhalojaconectada",
      simular: true,
      itens: [
        externo({ codigo: "A1", nome: "X", quantidade: 9 }),
        externo({ codigo: "NOVO", nome: "Y", quantidade: 1 })
      ]
    });

    expect(resumo.criados).toBe(1);
    expect(resumo.saldoAjustado).toBe(2);
    expect(mock(createProduct)).not.toHaveBeenCalled();
    expect(mock(MoveStockService)).not.toHaveBeenCalled();
  });

  it("falha de um item não derruba os outros", async () => {
    mock(createProduct)
      .mockRejectedValueOnce(new Error("ERR_PRODUCT_SKU_ALREADY_EXISTS"))
      .mockResolvedValueOnce({ id: 5, type: "peca", stock: 0 });

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "planilha",
      itens: [
        externo({ codigo: "A1", nome: "X", quantidade: 1 }),
        externo({ codigo: "A2", nome: "Y", quantidade: 1 })
      ]
    });

    expect(resumo.falhas).toEqual([
      { codigo: "A1", erro: "ERR_PRODUCT_SKU_ALREADY_EXISTS" }
    ]);
    expect(resumo.criados).toBe(1);
  });
});

describe("tracksStock — saldo que vale por produto (Rei do Celular 09/11)", () => {
  it("grava a decisão da origem no produto existente, junto do resto", async () => {
    const p = existente({ tracksStock: null });
    mock(Product.findAll).mockResolvedValue([p]);

    const resumo = await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "gestaoclick",
      itens: [externo({ codigo: "A1", nome: "TELA A11", controlaEstoque: false })]
    });

    expect(p.update).toHaveBeenCalledWith({ tracksStock: false });
    expect(resumo.atualizados).toBe(1);
  });

  it("decisão igual à gravada não gera update", async () => {
    const p = existente({ tracksStock: true });
    mock(Product.findAll).mockResolvedValue([p]);

    await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "gestaoclick",
      itens: [externo({ codigo: "A1", nome: "TELA A11", quantidade: 10, controlaEstoque: true })]
    });

    expect(p.update).not.toHaveBeenCalled();
  });

  it("origem que não opina (campo ausente) não toca na coluna", async () => {
    const p = existente({ tracksStock: true });
    mock(Product.findAll).mockResolvedValue([p]);

    await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "minhalojaconectada",
      itens: [externo({ codigo: "A1", nome: "TELA A11" })]
    });

    expect(p.update).not.toHaveBeenCalled();
  });

  it("produto criado nesta rodada também recebe a decisão", async () => {
    const update = jest.fn();
    mock(createProduct).mockImplementation(async (dados: any) => ({ id: 99, ...dados, stock: 0, type: "peca", update }));

    await SincronizarEstoqueService({
      companyId: COMPANY,
      origem: "gestaoclick",
      itens: [externo({ codigo: "F1", nome: "Fone JBL 510", quantidade: 2, controlaEstoque: true })]
    });

    expect(update).toHaveBeenCalledWith({ tracksStock: true });
  });
});
