jest.mock("../../../models/LeadClick", () => ({
  __esModule: true,
  default: {
    findOne: jest.fn(),
    findOrCreate: jest.fn(),
    update: jest.fn(),
    destroy: jest.fn()
  }
}));

// Models mockados por factory (não carrega o Sequelize real / sem banco).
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
import AplicarOrigemAoTicketService, {
  origemDaRegra,
  origemDoClique
} from "../AplicarOrigemAoTicketService";
import { esquecerRegrasDaEmpresa } from "../cacheDeRegras";
import { get as lerDoRedis } from "../../../libs/cache";
import LeadOriginRule from "../../../models/LeadOriginRule";
import TicketOrigin from "../../../models/TicketOrigin";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 9;
const TICKET = 37020;

// A frase real da campanha do Google da IBTECH, já normalizada — é assim que
// ela fica gravada em `LeadOriginRules.marcador`.
const MARCADOR =
  "ola, vim do google e gostaria de solicitar um atendimento especializado!";

const regra = {
  id: 1,
  companyId: EMPRESA,
  marcador: MARCADOR,
  plataforma: "google",
  campanha: "Celular geral / JBL",
  status: "confirmada"
};

beforeEach(() => {
  jest.clearAllMocks();
  esquecerRegrasDaEmpresa(EMPRESA);
  mock(LeadOriginRule.findAll).mockResolvedValue([regra]);
  mock(TicketOrigin.bulkCreate).mockImplementation(async (linhas: any) => linhas);
  mock(lerDoRedis).mockResolvedValue(null);
});

describe("a ordem dos filtros", () => {
  it("mensagem curta NÃO consulta o banco", async () => {
    // É o desenho inteiro: o caminho roda em toda mensagem recebida, e o
    // marcador aparece em ~32 por semana. Se o filtro barato deixasse passar,
    // cada "oi" custaria uma consulta.
    await DetectarOrigemDoLeadService(TICKET, EMPRESA, "oi");

    expect(LeadOriginRule.findAll).not.toHaveBeenCalled();
    expect(TicketOrigin.bulkCreate).not.toHaveBeenCalled();
  });

  it("frase longa que não casa com regra nenhuma NÃO grava", async () => {
    await DetectarOrigemDoLeadService(
      TICKET,
      EMPRESA,
      "Bom dia, preciso trocar a tela do meu celular, quanto custa?"
    );

    expect(LeadOriginRule.findAll).toHaveBeenCalled();
    expect(TicketOrigin.bulkCreate).not.toHaveBeenCalled();
  });

  it("empresa sem regra nenhuma não tenta casar", async () => {
    mock(LeadOriginRule.findAll).mockResolvedValue([]);

    await DetectarOrigemDoLeadService(
      TICKET,
      EMPRESA,
      "Olá, vim do Google e gostaria de solicitar um atendimento especializado!"
    );

    expect(TicketOrigin.bulkCreate).not.toHaveBeenCalled();
  });
});

describe("o casamento", () => {
  it("reconhece a frase como o cliente a enviou, com acento e maiúscula", async () => {
    await DetectarOrigemDoLeadService(
      TICKET,
      EMPRESA,
      "Olá, vim do Google e gostaria de solicitar um atendimento especializado!"
    );

    expect(TicketOrigin.bulkCreate).toHaveBeenCalledTimes(1);
    const [linhas] = mock(TicketOrigin.bulkCreate).mock.calls[0];
    expect(linhas).toEqual([
      expect.objectContaining({
        ticketId: TICKET,
        companyId: EMPRESA,
        ruleId: regra.id,
        plataforma: "google",
        campanha: "Celular geral / JBL",
        marcador: MARCADOR
      })
    ]);
  });

  it("reconhece a mesma frase sem acento e com espaço sobrando", async () => {
    await DetectarOrigemDoLeadService(
      TICKET,
      EMPRESA,
      "  Ola, vim  do Google e gostaria de solicitar um atendimento especializado!  "
    );

    expect(TicketOrigin.bulkCreate).toHaveBeenCalledTimes(1);
  });

  it("NÃO confunde as duas campanhas do Google da mesma empresa", async () => {
    // "...especializado ibtech" é outra campanha. Casar por prefixo ou por
    // "contém" atribuiria a campanha errada a 992 atendimentos.
    await DetectarOrigemDoLeadService(
      TICKET,
      EMPRESA,
      "Olá, vim do Google e gostaria de solicitar um atendimento especializado ibtech"
    );

    expect(TicketOrigin.bulkCreate).not.toHaveBeenCalled();
  });

  it("grava com `ignoreDuplicates` — a trava é o índice único", async () => {
    // Ler-comparar-gravar deixaria janela entre a leitura e a escrita, e duas
    // mensagens do mesmo cliente chegando juntas passariam as duas.
    await DetectarOrigemDoLeadService(
      TICKET,
      EMPRESA,
      "Olá, vim do Google e gostaria de solicitar um atendimento especializado!"
    );

    const [, opcoes] = mock(TicketOrigin.bulkCreate).mock.calls[0];
    expect(opcoes).toEqual(expect.objectContaining({ ignoreDuplicates: true }));
  });
});

describe("o cache das regras", () => {
  it("não consulta o banco de novo na segunda mensagem", async () => {
    const corpo = "Olá, vim do Google e gostaria de solicitar um atendimento especializado!";

    await DetectarOrigemDoLeadService(TICKET, EMPRESA, corpo);
    await DetectarOrigemDoLeadService(TICKET + 1, EMPRESA, corpo);

    expect(LeadOriginRule.findAll).toHaveBeenCalledTimes(1);
    expect(TicketOrigin.bulkCreate).toHaveBeenCalledTimes(2);
  });

  it("só carrega as CONFIRMADAS", async () => {
    // A regra "ignorada" existe para a frase sumir das sugestões; se ela
    // atribuísse origem, ignorar não teria efeito nenhum.
    await DetectarOrigemDoLeadService(TICKET, EMPRESA, "x".repeat(40));

    const [opcoes] = mock(LeadOriginRule.findAll).mock.calls[0];
    expect(opcoes.where).toEqual(
      expect.objectContaining({ companyId: EMPRESA, status: "confirmada" })
    );
  });
});

describe("nunca derruba a mensagem do cliente", () => {
  it("engole falha do banco ao ler as regras", async () => {
    mock(LeadOriginRule.findAll).mockRejectedValue(new Error("banco fora"));

    await expect(
      DetectarOrigemDoLeadService(TICKET, EMPRESA, "x".repeat(40))
    ).resolves.toBeUndefined();
  });

  it("engole falha do banco ao gravar", async () => {
    mock(TicketOrigin.bulkCreate).mockRejectedValue(new Error("banco fora"));

    await expect(
      DetectarOrigemDoLeadService(
        TICKET,
        EMPRESA,
        "Olá, vim do Google e gostaria de solicitar um atendimento especializado!"
      )
    ).resolves.toBeUndefined();
  });

  it("sem ticket ou sem empresa, sai calado", async () => {
    await DetectarOrigemDoLeadService(0, EMPRESA, "x".repeat(40));
    await DetectarOrigemDoLeadService(TICKET, 0, "x".repeat(40));

    expect(LeadOriginRule.findAll).not.toHaveBeenCalled();
  });
});

describe("AplicarOrigemAoTicketService é o único escritor", () => {
  it("aceita uma lista — é o mesmo caminho do backfill", async () => {
    await AplicarOrigemAoTicketService([1, 2, 3], EMPRESA, origemDaRegra(regra as any));

    const [linhas] = mock(TicketOrigin.bulkCreate).mock.calls[0];
    expect(linhas).toHaveLength(3);
    expect(linhas.map((l: any) => l.ticketId)).toEqual([1, 2, 3]);
  });

  it("lista vazia não vira consulta", async () => {
    await AplicarOrigemAoTicketService([], EMPRESA, origemDaRegra(regra as any));
    expect(TicketOrigin.bulkCreate).not.toHaveBeenCalled();
  });

  it("copia a campanha em vez de guardar só o ruleId", async () => {
    // A origem é uma fotografia: renomear a campanha amanhã não pode reescrever
    // o que já aconteceu, e apagar a regra não pode apagar a origem.
    await AplicarOrigemAoTicketService([TICKET], EMPRESA, origemDaRegra(regra as any));

    const [linhas] = mock(TicketOrigin.bulkCreate).mock.calls[0];
    expect(linhas[0].plataforma).toBe("google");
    expect(linhas[0].campanha).toBe("Celular geral / JBL");
    expect(linhas[0].marcador).toBe(MARCADOR);
  });
});
