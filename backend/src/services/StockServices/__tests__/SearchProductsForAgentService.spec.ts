jest.mock("../../../models/Product", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), findOne: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../ConsultarOutrasUnidadesService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import { Op } from "sequelize";

import SearchProductsForAgentService from "../SearchProductsForAgentService";
import ConsultarOutrasUnidadesService from "../ConsultarOutrasUnidadesService";
import Product from "../../../models/Product";
import Whatsapp from "../../../models/Whatsapp";
import AppError from "../../../errors/AppError";

const mock = (fn: any) => fn as jest.Mock;

const CONEXAO = 9;
const EMPRESA = 5;

const produto = (extra: any = {}) => ({
  id: 1,
  name: "Tela iPhone 11 (original)",
  sku: "TL11",
  unit: "UN",
  salePrice: 389.9,
  stock: 3,
  type: "peca",
  ...extra
});

/** O que o serviço de outras unidades devolve quando conseguiu perguntar. */
const outras = (quantidade: number, detalhe: any[] = []) => ({
  consultado: true,
  local: 0,
  outras: quantidade,
  detalhe,
  em: new Date()
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(Whatsapp.findByPk).mockResolvedValue({ id: CONEXAO, companyId: EMPRESA });
  mock(Product.findAll).mockResolvedValue([produto()]);
  // por padrão a loja CONTROLA quantidade (algum produto tem saldo)
  mock(Product.findOne).mockResolvedValue({ id: 1 });
  mock(ConsultarOutrasUnidadesService).mockResolvedValue({
    consultado: false,
    local: null,
    outras: null,
    detalhe: [],
    em: null,
    motivo: "sem_integracao"
  });
});

describe("o que o agente recebe", () => {
  it("nome, preço, disponibilidade E o saldo desta unidade", async () => {
    /*
     * O saldo vem por padrão desde 2026-08-18. Quem recebe esta resposta é o
     * agente da PRÓPRIA loja — o que ele conta ao cliente é decisão do prompt
     * dele, não desta API.
     */
    const r = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela iphone 11"
    });

    expect(r[0]).toEqual({
      name: "Tela iPhone 11 (original)",
      sku: "TL11",
      unit: "UN",
      price: 389.9,
      available: true,
      quantity: 3
    });
  });

  it("`quantidade=false` devolve o comportamento antigo", async () => {
    const r = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela",
      quantidade: false
    });

    expect(r[0]).not.toHaveProperty("quantity");
    expect(r[0].available).toBe(true);
  });

  it("saldo zero é indisponível", async () => {
    mock(Product.findAll).mockResolvedValue([produto({ stock: 0 })]);

    const r = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela"
    });

    expect(r[0].available).toBe(false);
  });

  it("serviço está sempre disponível — mão de obra não acaba", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ name: "Troca de tela", type: "servico", stock: 0 })
    ]);

    const r = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "troca"
    });

    expect(r[0].available).toBe(true);
    expect(r[0]).not.toHaveProperty("quantity");
  });

  it("serviço não expõe saldo nem quando pedido", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ type: "servico", stock: 0 })
    ]);

    const r = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "troca",
      quantidade: true
    });

    expect(r[0]).not.toHaveProperty("quantity");
  });
});

describe("modelo exato (compatibleModels)", () => {
  /*
   * O caso real que motivou o campo (Tupã, 2026-08-24): o cliente pediu
   * "note 12" e o agente cotou a frontal do NOTE 11/11S/12S por ser a mais
   * barata. A decisão "serve ou não" sai do LLM e vira comparação aqui.
   */
  it("marca exactModel comparando contra a lista, não contra o nome", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({
        name: "FRONTAL NOTE 12 4G - POCO X5 S/ ARO INCELL",
        compatibleModels: ["NOTE 12 4G", "POCO X5"]
      }),
      produto({
        name: "FRONTAL NOTE 11 4G - NOTE 11S - NOTE 12S S/ ARO INCELL",
        compatibleModels: ["NOTE 11 4G", "NOTE 11S", "NOTE 12S"]
      })
    ]);

    const r = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "frontal note 12",
      modelo: "note 12"
    });

    expect(r[0].exactModel).toBe(true);
    expect(r[1].exactModel).toBe(false);
  });

  it("peça sem lista extraída NÃO ganha exactModel — não sei ≠ não serve", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ compatibleModels: null })
    ]);

    const r = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela iphone 11",
      modelo: "iphone 11"
    });

    expect(r[0]).not.toHaveProperty("exactModel");
  });

  it("sem o parâmetro modelo, nada de exactModel — resposta igual à de antes", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ compatibleModels: ["IPHONE 11"] })
    ]);

    const r = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela iphone 11"
    });

    expect(r[0]).not.toHaveProperty("exactModel");
  });
});

describe("peça exata (exactPart)", () => {
  /*
   * O caso real (Tupã, 2026-08-24): o cliente pediu a TELA do J8, a busca
   * casou "CAMERA FRONTAL SAMSUNG J8" — porque "FRONTAL" está dentro de
   * "CAMERA FRONTAL" — e o exactModel ainda confirmava, já que o aparelho era
   * mesmo o J8. Sem falar da peça, não havia como descartar.
   */
  it("marca exactPart false na peça errada do aparelho certo", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ name: "FRONTAL J8 OLED" }),
      produto({ name: "Camera Frontal Samsung J8 (478)" })
    ]);

    const r = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "frontal samsung j8",
      peca: "tela"
    });

    expect(r[0].exactPart).toBe(true);
    expect(r[1].exactPart).toBe(false);
  });

  it("sinônimo do balcão é a mesma peça (dock → placa de carga)", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ name: "PLACA DE CARGA EDGE 30 NEO (151)" })
    ]);

    const r = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "placa de carga edge 30 neo",
      peca: "dock de carga"
    });

    expect(r[0].exactPart).toBe(true);
  });

  it("nome fora do padrão NÃO ganha exactPart — não sei ≠ não serve", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ name: "PRODUTO SEM PADRAO 123" })
    ]);

    const r = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "produto",
      peca: "tela"
    });

    expect(r[0]).not.toHaveProperty("exactPart");
  });

  it("sem o parâmetro peca, resposta igual à de antes", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ name: "Camera Frontal Samsung J8 (478)" })
    ]);

    const r = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "frontal samsung j8"
    });

    expect(r[0]).not.toHaveProperty("exactPart");
  });
});

describe("a busca casa como o cliente escreve", () => {
  const termosDaBusca = () => {
    const where: any = mock(Product.findAll).mock.calls[0][0].where;
    return where[Op.and];
  };

  it("todos os termos precisam bater, em qualquer ordem", async () => {
    /*
     * Um ILIKE da frase inteira acharia "Tela iPhone 11 Original" mas não
     * "iPhone 11 — tela original". O cliente não escreve como o cadastro.
     */
    await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela iphone 11"
    });

    const grupos = termosDaBusca();
    expect(grupos).toHaveLength(3);
  });

  /*
   * Cada condição é um `Sequelize.where(translate(lower(coluna), ...), LIKE)`.
   * Estas duas funções cavam esse objeto para o teste continuar falando de
   * "qual coluna" e "o que está sendo procurado", e não da forma interna.
   */
  const colunaDe = (condicao: any): string => {
    // O argumento do lower() é a coluna crua ou, no caso do JSONB de
    // modelos, um cast(coluna, text) — uma camada a mais até o `.col`.
    const argumento = condicao.attribute.args[0].args[0];
    return argumento.col ?? argumento.val?.col;
  };
  const procuradoEm = (condicao: any): string => condicao.logic[Op.like];

  it("cada termo procura em nome, código, categoria e modelos", async () => {
    await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "tela" });

    const [grupo] = termosDaBusca();
    expect(grupo[Op.or].map(colunaDe)).toEqual([
      "name",
      "sku",
      "category",
      "compatibleModels"
    ]);
  });

  describe("acento não conta, nos dois sentidos", () => {
    /*
     * O cliente digita pelo WhatsApp e não acentua; o cadastro acentua às
     * vezes. No catálogo da Tupã, dos 95 produtos que falam de "botão", 81
     * estão escritos "BOTAO" — cada grafia escondia a outra.
     */
    it("termo acentuado procura a forma sem acento", async () => {
      await SearchProductsForAgentService({
        whatsappId: CONEXAO,
        q: "câmera traseira"
      });

      const [camera] = termosDaBusca();
      expect(procuradoEm(camera[Op.or][0])).toBe("%camera%");
    });

    it("termo sem acento continua igual", async () => {
      await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "botao" });

      const [botao] = termosDaBusca();
      expect(procuradoEm(botao[Op.or][0])).toBe("%botao%");
    });

    it("a coluna também é normalizada — senão só um lado funcionaria", async () => {
      await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "botao" });

      const [grupo] = termosDaBusca();
      const condicao = grupo[Op.or][0];
      expect(condicao.attribute.fn).toBe("translate");
      expect(condicao.attribute.args[0].fn).toBe("lower");
    });

    it("compara com LIKE, não ILIKE: o lower já aconteceu dos dois lados", async () => {
      await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "TELA" });

      const [grupo] = termosDaBusca();
      const comparadores = Object.getOwnPropertySymbols(grupo[Op.or][0].logic);

      expect(comparadores).toContain(Op.like);
      expect(comparadores).not.toContain(Op.iLike);
      expect(procuradoEm(grupo[Op.or][0])).toBe("%tela%");
    });
  });

  it("espaços a mais não viram termo vazio", async () => {
    // Termo vazio casaria com tudo e devolveria o catálogo inteiro.
    await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "  tela   iphone  "
    });

    expect(termosDaBusca()).toHaveLength(2);
  });

  it("quem tem em estoque aparece primeiro, e depois quem tem na outra unidade", async () => {
    await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "tela" });

    const [local, outra, nome] = mock(Product.findAll).mock.calls[0][0].order;

    expect(local).toEqual(["stock", "DESC"]);
    expect(nome).toEqual(["name", "ASC"]);

    /*
     * `NULLS LAST` explícito: no Postgres o padrão do DESC é NULLS FIRST, e
     * sem ele produto NUNCA consultado subiria na frente de quem
     * comprovadamente tem saldo na outra loja.
     */
    expect(String(outra.val)).toBe('"stockOtherUnits" DESC NULLS LAST');
  });

  it("produto inativo não aparece", async () => {
    await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "tela" });

    expect(mock(Product.findAll).mock.calls[0][0].where.active).toBe(true);
  });
});

describe("busca vazia é erro, não lista vazia", () => {
  it("sem termo, recusa", async () => {
    /*
     * Devolver [] faria o agente dizer "não temos" para uma pergunta que ele
     * nunca chegou a fazer. "Não encontrei" e "não perguntei direito" são
     * coisas diferentes.
     */
    const erro = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "   "
    }).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.statusCode).toBe(400);
    expect(Product.findAll).not.toHaveBeenCalled();
  });
});

describe("isolamento entre lojas", () => {
  it("a empresa vem da CONEXÃO, nunca do chamador", async () => {
    // É o que impede o token de uma loja ler o catálogo de outra.
    await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "tela" });

    expect(mock(Product.findAll).mock.calls[0][0].where.companyId).toBe(EMPRESA);
    expect(mock(Whatsapp.findByPk).mock.calls[0][0]).toBe(CONEXAO);
  });

  it("conexão inexistente dá 404 e não consulta produto", async () => {
    mock(Whatsapp.findByPk).mockResolvedValue(null);

    const erro = await SearchProductsForAgentService({
      whatsappId: 999,
      q: "tela"
    }).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(Product.findAll).not.toHaveBeenCalled();
  });
});

describe("tamanho da resposta", () => {
  it("no máximo 10 por padrão", async () => {
    // Resposta gigante infla o prompt do agente sem ajudar o cliente.
    await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "tela" });

    expect(mock(Product.findAll).mock.calls[0][0].limit).toBe(10);
  });

  it("o teto de 25 não se ultrapassa nem pedindo", async () => {
    await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela",
      limit: 500
    });

    expect(mock(Product.findAll).mock.calls[0][0].limit).toBe(25);
  });
});

describe("o saldo das outras unidades", () => {
  it("consulta SÓ o que está zerado aqui", async () => {
    /*
     * Produto com saldo local já é um "temos": descobrir que a outra unidade
     * também tem não muda a frase do agente, e cada consulta custa uma
     * chamada de uma cota de 60 por minuto.
     */
    mock(Product.findAll).mockResolvedValue([
      produto({ id: 1, stock: 3 }),
      produto({ id: 2, stock: 0, sku: "TL12" })
    ]);

    await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "tela" });

    expect(mock(ConsultarOutrasUnidadesService)).toHaveBeenCalledTimes(1);
    expect(mock(ConsultarOutrasUnidadesService)).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: EMPRESA,
        product: expect.objectContaining({ id: 2 })
      })
    );
  });

  it("não consulta serviço — mão de obra não fica em outra unidade", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ id: 3, stock: 0, type: "servico" })
    ]);

    await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "instalacao" });

    expect(mock(ConsultarOutrasUnidadesService)).not.toHaveBeenCalled();
  });

  it("no máximo 3 consultas por pergunta", async () => {
    /*
     * Uma busca larga ("capa") pode voltar 10 zerados. Dez chamadas por
     * pergunta gastariam a cota de 60/min em seis perguntas — e derrubariam a
     * sincronização do saldo local junto, que usa o mesmo token.
     */
    mock(Product.findAll).mockResolvedValue(
      Array.from({ length: 10 }, (_, i) =>
        produto({ id: 10 + i, stock: 0, sku: `X${i}` })
      )
    );

    await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "capa" });

    expect(mock(ConsultarOutrasUnidadesService)).toHaveBeenCalledTimes(3);
  });

  it("consulta lenta NÃO segura a resposta: passa o orçamento, responde com a coluna", async () => {
    /*
     * 03/09: três chamadas em série com 30 s de timeout cada seguravam a
     * busca até 90 s; o agente de IA aborta em 8 s e dizia ao cliente que
     * "o estoque demorou" com a peça na prateleira. Quem não volta em 4 s
     * fica em segundo plano; a resposta sai com `stockOtherUnits` do job.
     */
    jest.useFakeTimers();
    try {
      mock(Product.findAll).mockResolvedValue([
        produto({ id: 2, stock: 0, stockOtherUnits: 8 })
      ]);
      mock(ConsultarOutrasUnidadesService).mockReturnValue(
        new Promise(() => {}) as any
      );

      const pendente = SearchProductsForAgentService({
        whatsappId: CONEXAO,
        q: "tela"
      });
      // Deixa o serviço chegar ao `setTimeout` do orçamento antes de avançar.
      for (let i = 0; i < 20; i += 1) await Promise.resolve();
      jest.advanceTimersByTime(4_100);
      const [item] = await pendente;

      expect(item.available).toBe(false);
      expect(item.availableOtherUnits).toBe(true);
      expect(item.quantityOtherUnits).toBe(8);
    } finally {
      jest.useRealTimers();
    }
  });

  it("NUNCA soma a outra unidade no available", async () => {
    /*
     * O cliente que vem buscar encontra o que está NESTA prateleira. Somar
     * faria o agente dizer "temos" de uma peça que está em outra cidade.
     */
    mock(Product.findAll).mockResolvedValue([produto({ id: 2, stock: 0 })]);
    mock(ConsultarOutrasUnidadesService).mockResolvedValue(outras(8));

    const [item] = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela"
    });

    expect(item.available).toBe(false);
    expect(item.availableOtherUnits).toBe(true);
  });

  it("as DUAS quantidades saem na resposta padrão", async () => {
    /*
     * É o que o agente precisa para a frase inteira: "tenho 2 aqui e mais 8 na
     * outra unidade". Antes ele recebia só os booleanos e não sabia se dava
     * para vender uma peça ou quarenta.
     */
    // Com saldo local não há consulta ao vivo: o número da outra unidade vem
    // da coluna, preenchida pelo job.
    mock(Product.findAll).mockResolvedValue([
      produto({ id: 2, stock: 2, stockOtherUnits: 8 })
    ]);

    const [item] = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela"
    });

    expect(item.quantity).toBe(2);
    expect(item.quantityOtherUnits).toBe(8);
    expect(item.available).toBe(true);
    expect(item.availableOtherUnits).toBe(true);
  });

  it("`quantidade=false` esconde as duas, e mantém os booleanos", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ id: 2, stock: 0, stockOtherUnits: 8 })
    ]);

    const [item] = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela",
      quantidade: false
    });

    expect(item).not.toHaveProperty("quantity");
    expect(item).not.toHaveProperty("quantityOtherUnits");
    expect(item.availableOtherUnits).toBe(true);
  });

  it("o nome da filial continua fora da resposta do agente", async () => {
    /*
     * Ele não é gravado, então viria só nas consultas novas e sumiria nas que
     * caem no cache de 120s. Intermitente é pior do que ausente.
     */
    mock(Product.findAll).mockResolvedValue([produto({ id: 2, stock: 0 })]);
    mock(ConsultarOutrasUnidadesService).mockResolvedValue(
      outras(8, [{ unidade: "Tigre Cell", quantidade: 8 }])
    );

    const [item] = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela"
    });

    expect(item).not.toHaveProperty("otherUnits");
  });

  it("não afirma nada quando não conseguiu perguntar", async () => {
    /*
     * Sem integração, com a cota estourada ou com produto que não existe lá, o
     * campo não vem. O agente não deve dizer "não tem em outra unidade" quando
     * o que houve foi não ter conseguido perguntar.
     */
    mock(Product.findAll).mockResolvedValue([produto({ id: 2, stock: 0 })]);
    mock(ConsultarOutrasUnidadesService).mockResolvedValue({
      consultado: false,
      local: 0,
      outras: null,
      detalhe: [],
      em: null,
      motivo: "falhou"
    });

    const [item] = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela",
      quantidade: true
    });

    expect(item).not.toHaveProperty("availableOtherUnits");
    expect(item).not.toHaveProperty("quantityOtherUnits");
  });

  it("consultado e sem saldo em outra unidade é uma AFIRMAÇÃO, não silêncio", async () => {
    mock(Product.findAll).mockResolvedValue([produto({ id: 2, stock: 0 })]);
    mock(ConsultarOutrasUnidadesService).mockResolvedValue(outras(0));

    const [item] = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela"
    });

    expect(item.availableOtherUnits).toBe(false);
  });
});

describe("o saldo das outras unidades vem da COLUNA, sem gastar chamada", () => {
  /*
   * A correção que mais muda a resposta do agente: antes, só os (no máximo)
   * três zerados consultados ao vivo tinham a informação, e os outros sete da
   * mesma resposta vinham mudos — o que o agente lia como "não tem em lugar
   * nenhum", quando ninguém tinha perguntado. A coluna é preenchida pelo job
   * das 3h e não custa chamada.
   */
  it("produto COM saldo local também informa a outra unidade", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ id: 1, stock: 3, stockOtherUnits: 8 })
    ]);

    const [item] = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela",
      quantidade: true
    });

    // Não foi consultado ao vivo: tem saldo aqui, a resposta não mudaria.
    expect(mock(ConsultarOutrasUnidadesService)).not.toHaveBeenCalled();
    expect(item.available).toBe(true);
    expect(item.availableOtherUnits).toBe(true);
    expect(item.quantityOtherUnits).toBe(8);
  });

  it("passa do teto de 3: o quarto zerado ainda informa, pela coluna", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ id: 1, stock: 0, stockOtherUnits: 1 }),
      produto({ id: 2, stock: 0, stockOtherUnits: 2 }),
      produto({ id: 3, stock: 0, stockOtherUnits: 3 }),
      produto({ id: 4, stock: 0, stockOtherUnits: 4 })
    ]);

    const itens = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "capa",
      quantidade: true
    });

    expect(mock(ConsultarOutrasUnidadesService)).toHaveBeenCalledTimes(3);
    expect(itens[3].quantityOtherUnits).toBe(4);
    expect(itens[3].availableOtherUnits).toBe(true);
  });

  it("a consulta ao vivo VENCE a coluna quando existe", async () => {
    // A coluna pode ter horas; quem acabou de perguntar tem o número de agora.
    mock(Product.findAll).mockResolvedValue([
      produto({ id: 2, stock: 0, stockOtherUnits: 99 })
    ]);
    mock(ConsultarOutrasUnidadesService).mockResolvedValue(outras(2));

    const [item] = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela",
      quantidade: true
    });

    expect(item.quantityOtherUnits).toBe(2);
  });

  it("consulta que falhou cai de volta na coluna, em vez de ficar muda", async () => {
    /*
     * Cota estourada não deve apagar o que já se sabia. O número da coluna é
     * velho, mas e melhor do que silêncio — silêncio o agente lê como "não
     * tem".
     */
    mock(Product.findAll).mockResolvedValue([
      produto({ id: 2, stock: 0, stockOtherUnits: 7 })
    ]);
    mock(ConsultarOutrasUnidadesService).mockResolvedValue({
      consultado: false,
      outras: null,
      detalhe: [],
      motivo: "falhou"
    });

    const [item] = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela",
      quantidade: true
    });

    expect(item.quantityOtherUnits).toBe(7);
  });

  it("coluna nula continua sem afirmar nada", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ id: 1, stock: 5, stockOtherUnits: null })
    ]);

    const [item] = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela",
      quantidade: true
    });

    expect(item).not.toHaveProperty("availableOtherUnits");
    expect(item).not.toHaveProperty("quantityOtherUnits");
  });

  it("zero na coluna É uma afirmação: consultado e não tem em lugar nenhum", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ id: 1, stock: 5, stockOtherUnits: 0 })
    ]);

    const [item] = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela"
    });

    expect(item.availableOtherUnits).toBe(false);
  });

  it("serviço nunca fala de outra unidade", async () => {
    // Mão de obra não fica guardada em filial.
    mock(Product.findAll).mockResolvedValue([
      produto({ id: 1, type: "servico", stock: 0, stockOtherUnits: 4 })
    ]);

    const [item] = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "troca",
      quantidade: true
    });

    expect(item).not.toHaveProperty("availableOtherUnits");
  });
});

/*
 * O cliente pede "dock" (131 mensagens em 60 dias) e o cadastro da Alfa
 * escreve "C-C FLEX <modelo>" — a palavra "dock" não existe em nenhum dos
 * 2.446 itens dela. Ver `termosDeBusca`.
 */
describe("sinônimos de peça na busca do agente", () => {
  const termosDaBusca = () =>
    mock(Product.findAll).mock.calls[0][0].where[Op.and];
  const procuradoEm = (condicao: any): string => condicao.logic[Op.like];

  it('"dock de carga" vira UM termo com as grafias do cadastro dentro', async () => {
    await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "dock de carga iphone 11"
    });

    const grupos = termosDaBusca();
    expect(grupos).toHaveLength(3);

    const procurados = grupos[0][Op.or].map(procuradoEm);
    expect(procurados).toEqual(
      expect.arrayContaining(["%dock%", "%c-c%", "%c/c%", "%conector de carga%"])
    );
    expect(procuradoEm(grupos[1][Op.or][0])).toBe("%iphone%");
    expect(procuradoEm(grupos[2][Op.or][0])).toBe("%11%");
  });

  it("e o exactPart reconhece o C-C FLEX como a mesma peça", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ name: "C-C FLEX IPH 11 PRO", stock: 2 })
    ]);

    const [item] = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "dock de carga",
      peca: "dock de carga"
    });

    expect(item.exactPart).toBe(true);
  });
});

describe("loja que não controla quantidade (Infotec 08/10)", () => {
  it("catálogo todo zerado → available null e sem quantity, sem consultar outras unidades", async () => {
    mock(Product.findAll).mockResolvedValue([produto({ stock: 0 })]);
    mock(Product.findOne).mockResolvedValue(null);

    const [item] = await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "tela" });

    expect(item.available).toBeNull();
    expect(item).not.toHaveProperty("quantity");
    expect(ConsultarOutrasUnidadesService).not.toHaveBeenCalled();
  });

  it("loja que controla: zerado continua available=false", async () => {
    mock(Product.findAll).mockResolvedValue([produto({ stock: 0 })]);
    mock(Product.findOne).mockResolvedValue({ id: 99 });

    const [item] = await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "tela" });

    expect(item.available).toBe(false);
    expect(item.quantity).toBe(0);
  });

  it("item com saldo dispensa a leitura extra", async () => {
    mock(Product.findAll).mockResolvedValue([produto({ stock: 4 })]);

    const [item] = await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "tela" });

    expect(item.available).toBe(true);
    expect(Product.findOne).not.toHaveBeenCalled();
  });
});

describe("saldo que vale por produto — tracksStock (Rei do Celular 09/11)", () => {
  it("acessório marcado true: zerado é em falta, mesmo com a empresa sem saldo nos nulos", async () => {
    mock(Product.findAll).mockResolvedValue([produto({ name: "Fone JBL 510", stock: 0, tracksStock: true })]);
    mock(Product.findOne).mockResolvedValue(null);

    const [item] = await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "fone" });

    expect(item.available).toBe(false);
    expect(item.quantity).toBe(0);
  });

  it("acessório com saldo sai com a quantidade", async () => {
    mock(Product.findAll).mockResolvedValue([produto({ name: "Fone JBL 510", stock: 2, tracksStock: true })]);

    const [item] = await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "fone" });

    expect(item.available).toBe(true);
    expect(item.quantity).toBe(2);
  });

  it("peça por encomenda marcada false fica DESCONHECIDA, mesmo ao lado de acessório com saldo", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ id: 1, name: "Película 3D", stock: 325, tracksStock: true }),
      produto({ id: 2, name: "Tela iPhone 11", stock: 0, tracksStock: false })
    ]);
    mock(Product.findOne).mockResolvedValue(null);

    const [acessorio, peca] = await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "tela" });

    expect(acessorio.available).toBe(true);
    expect(peca.available).toBeNull();
    expect(peca).not.toHaveProperty("quantity");
    // a peça desconhecida não gasta consulta de outra unidade
    expect(ConsultarOutrasUnidadesService).not.toHaveBeenCalled();
  });

  it("o saldo de quem tem decisão própria NÃO liga a regra da empresa para os nulos", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ id: 1, stock: 5, tracksStock: true }),
      produto({ id: 2, stock: 0, tracksStock: null })
    ]);
    mock(Product.findOne).mockResolvedValue(null);

    const [, semDecisao] = await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "tela" });

    expect(semDecisao.available).toBeNull();
    expect(mock(Product.findOne).mock.calls[0][0].where).toMatchObject({ tracksStock: null });
  });
});
