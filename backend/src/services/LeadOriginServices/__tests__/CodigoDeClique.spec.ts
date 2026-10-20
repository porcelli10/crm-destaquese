jest.mock("../../../models/LeadClick", () => ({
  __esModule: true,
  default: {
    findOne: jest.fn(),
    findOrCreate: jest.fn(),
    update: jest.fn(),
    destroy: jest.fn()
  }
}));

jest.mock("../../../models/LeadOriginRule", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));

jest.mock("../../../libs/cache", () => ({
  __esModule: true,
  get: jest.fn(),
  set: jest.fn()
}));

jest.mock("../../../models/TicketOrigin", () => ({
  __esModule: true,
  default: { bulkCreate: jest.fn(), update: jest.fn() }
}));

import DetectarOrigemDoLeadService from "../DetectarOrigemDoLeadService";
import { origemDoClique } from "../AplicarOrigemAoTicketService";
import { esquecerRegrasDaEmpresa } from "../cacheDeRegras";
import { limparPayload } from "../cliquesDeOrigem";
import { get as lerDoRedis } from "../../../libs/cache";
import LeadOriginRule from "../../../models/LeadOriginRule";
import TicketOrigin from "../../../models/TicketOrigin";
import {
  extrairCodigo,
  removerCodigo,
  PADRAO_DO_CODIGO_SQL
} from "../../../helpers/codigoDeOrigem";
import { normalizarMarcador } from "../../../helpers/marcadorDeOrigem";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 9;
const TICKET = 40001;

const FRASE = "Olá, vim do Google e gostaria de solicitar um atendimento especializado!";
const MARCADOR = normalizarMarcador(FRASE);

const regra = {
  id: 1,
  companyId: EMPRESA,
  marcador: MARCADOR,
  plataforma: "google",
  campanha: "Celular geral / JBL",
  status: "confirmada"
};

const linhaGravada = () => mock(TicketOrigin.bulkCreate).mock.calls[0][0][0];

beforeEach(() => {
  jest.clearAllMocks();
  esquecerRegrasDaEmpresa(EMPRESA);
  mock(LeadOriginRule.findAll).mockResolvedValue([regra]);
  mock(TicketOrigin.bulkCreate).mockImplementation(async (l: any) => l);
  mock(lerDoRedis).mockResolvedValue(null);
});

describe("o formato do código", () => {
  it("reconhece o código e devolve em minúsculas", () => {
    expect(extrairCodigo("Quero um orçamento [g7f3a2b]")).toBe("7f3a2b");
    // O corretor do celular deixa a primeira letra maiúscula com frequência
    // suficiente para importar — um código que não casa por isso é uma venda
    // sem origem.
    expect(extrairCodigo("Quero um orçamento [G7F3A2B]")).toBe("7f3a2b");
  });

  it("NÃO contém dois-pontos", () => {
    // `[g:7f3a2b]` seria o formato óbvio e casaria com o padrão `:nome` que o
    // Sequelize troca por replacement, derrubando a consulta que remove o
    // código do corpo. É a armadilha que já custou um deploy.
    expect(PADRAO_DO_CODIGO_SQL).not.toContain(":");
    expect(String(extrairCodigo("[g:7f3a2b]"))).not.toBe("7f3a2b");
  });

  it("ignora colchete que não é código", () => {
    ["[abc123]", "[g]", "[g12]", "texto [ normal ] aqui"].forEach(t =>
      expect(extrairCodigo(t)).toBeNull()
    );
  });
});

describe("o código NÃO pode quebrar o casamento de frase", () => {
  it("a frase com código normaliza igual à frase sem código", () => {
    // Este é o defeito que a fatia 2 introduziria se o código não fosse
    // removido antes: cada lead teria texto único, nenhuma regra casaria, e a
    // lista de sugestões viraria um grupo de 1 contato por lead.
    expect(normalizarMarcador(`${FRASE} [g7f3a2b]`)).toBe(MARCADOR);
    expect(normalizarMarcador(`[g7f3a2b] ${FRASE}`)).toBe(MARCADOR);
  });

  it("dois leads com códigos DIFERENTES viram o mesmo marcador", () => {
    expect(normalizarMarcador(`${FRASE} [gaaaa11]`)).toBe(
      normalizarMarcador(`${FRASE} [gbbbb22]`)
    );
  });

  it("removerCodigo não deixa as palavras coladas", () => {
    expect(removerCodigo("quero[g7f3a2b]orcamento")).toBe(
      "quero orcamento"
    );
  });
});

describe("a precedência entre clique e frase", () => {
  it("clique registrado vence a frase — é ele que tem o gclid", async () => {
    mock(lerDoRedis).mockResolvedValue(
      JSON.stringify({
        gclid: "Cj0KCQjw_ZERO",
        utm_campaign: "Notebook - Manaus",
        utm_source: "google"
      })
    );

    await DetectarOrigemDoLeadService(TICKET, EMPRESA, `${FRASE} [g7f3a2b]`);

    const linha = linhaGravada();
    expect(linha.plataforma).toBe("google");
    expect(linha.campanha).toBe("Notebook - Manaus");
    expect(linha.clickId).toBe("Cj0KCQjw_ZERO");
    // Veio do clique, não da regra.
    expect(linha.ruleId).toBeNull();
  });

  /*
   * O caso da Maxtec/Protec (2026-09-16): a agência trabalha por marca, e os
   * oito grupos da campanha "Importadas A" chegam com a MESMA frase no
   * WhatsApp. O grupo (`utm_content`) e a palavra-chave (`utm_term`) já
   * vinham no clique e eram descartados — "Protec › Importadas A › Miele"
   * não existia em lugar nenhum.
   */
  it("o grupo de anúncios e a palavra-chave do clique são GRAVADOS", async () => {
    mock(lerDoRedis).mockResolvedValue(
      JSON.stringify({
        gclid: "Cj0KCQjw_ZERO",
        utm_campaign: "protec-importadas-a",
        utm_content: "Miele",
        utm_term: "assistência técnica miele"
      })
    );

    await DetectarOrigemDoLeadService(TICKET, EMPRESA, `${FRASE} [g7f3a2b]`);

    const linha = linhaGravada();
    expect(linha.campanha).toBe("protec-importadas-a");
    expect(linha.grupo).toBe("Miele");
    expect(linha.palavraChave).toBe("assistência técnica miele");
  });

  it("pela FRASE, grupo e palavra-chave ficam nulos — a mensagem não os carrega", async () => {
    mock(lerDoRedis).mockResolvedValue(null);

    await DetectarOrigemDoLeadService(TICKET, EMPRESA, FRASE);

    const linha = linhaGravada();
    expect(linha.ruleId).not.toBeNull();
    expect(linha.grupo).toBeNull();
    expect(linha.palavraChave).toBeNull();
  });

  it("código SEM clique registrado cai na frase, e não em 'outro'", async () => {
    // Redis expirado ou fora do ar. Dizer "outra origem" aqui apagaria uma
    // frase que identifica a campanha perfeitamente — trocaria informação boa
    // por ruim.
    mock(lerDoRedis).mockResolvedValue(null);

    await DetectarOrigemDoLeadService(TICKET, EMPRESA, `${FRASE} [g7f3a2b]`);

    const linha = linhaGravada();
    expect(linha.plataforma).toBe("google");
    expect(linha.campanha).toBe("Celular geral / JBL");
    expect(linha.ruleId).toBe(regra.id);
  });

  it("código sem clique E sem frase conhecida vira 'outro', não um palpite", async () => {
    mock(LeadOriginRule.findAll).mockResolvedValue([]);

    await DetectarOrigemDoLeadService(
      TICKET,
      EMPRESA,
      "Boa tarde, quero saber sobre o conserto [g7f3a2b]"
    );

    const linha = linhaGravada();
    expect(linha.plataforma).toBe("outro");
    expect(linha.campanha).toBeNull();
    expect(linha.marcador).toBe("[g7f3a2b]");
  });

  it("mensagem CURTA com código ainda é detectada", async () => {
    // O filtro de 25 caracteres é sobre a frase. Um código é uma afirmação
    // explícita e não depende de tamanho de texto nenhum.
    mock(lerDoRedis).mockResolvedValue(
      JSON.stringify({ gclid: "abc", utm_campaign: "X" })
    );

    await DetectarOrigemDoLeadService(TICKET, EMPRESA, "oi [g7f3a2b]");

    expect(TicketOrigin.bulkCreate).toHaveBeenCalledTimes(1);
    expect(linhaGravada().clickId).toBe("abc");
  });
});

describe("a plataforma que o clique descreve", () => {
  it("o gclid decide sozinho, mesmo com utm_source errado", () => {
    // Quem monta a landing digita o utm à mão e erra. O gclid só existe em
    // clique de Google Ads.
    expect(
      origemDoClique("x1234", { gclid: "abc", utm_source: "facebook" })
        .plataforma
    ).toBe("google");
  });

  it("reconhece as grafias comuns de utm_source", () => {
    const casos: Array<[string, string]> = [
      ["google", "google"],
      ["Google-Ads", "google"],
      ["adwords", "google"],
      ["instagram", "instagram"],
      ["facebook", "meta"],
      ["tiktok", "tiktok"]
    ];
    casos.forEach(([fonte, esperado]) =>
      expect(origemDoClique("x1234", { utm_source: fonte }).plataforma).toBe(
        esperado
      )
    );
  });

  it("fonte desconhecida vira 'outro', nunca 'google' por otimismo", () => {
    expect(
      origemDoClique("x1234", { utm_source: "newsletter" }).plataforma
    ).toBe("outro");
  });
});

describe("o payload que a landing manda", () => {
  it("só aceita os campos da lista, e descarta o resto", () => {
    // Lista de permitidos e não de proibidos: com uma lista de proibidos, o
    // primeiro campo que alguém inventasse entraria.
    const limpo: any = limparPayload({
      gclid: "abc",
      utm_campaign: "X",
      senha: "nao deveria entrar",
      script: "<img onerror=1>"
    });

    expect(limpo).toEqual({ gclid: "abc", utm_campaign: "X" });
  });

  it("corta valor gigante — o endpoint é público", () => {
    const limpo: any = limparPayload({ gclid: "a".repeat(5000) });
    expect(limpo.gclid.length).toBe(512);
  });

  it("ignora o que não é string", () => {
    const limpo: any = limparPayload({ gclid: { a: 1 }, utm_source: 42 });
    expect(limpo).toEqual({});
  });
});
