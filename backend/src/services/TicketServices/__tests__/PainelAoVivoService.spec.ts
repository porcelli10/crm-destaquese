jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/User", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: {} }));

import { Op } from "sequelize";

import PainelAoVivoService from "../PainelAoVivoService";
import Ticket from "../../../models/Ticket";
import Message from "../../../models/Message";
import User from "../../../models/User";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 9;

const CONEXAO_OFICIAL = { id: 19, name: "Ibtech", channel: "official" };

/** Um atendimento como o Sequelize o devolveria, com as associações. */
const ticket = (extra: any = {}) => ({
  id: 1,
  uuid: "uuid-1",
  status: "open",
  userId: null,
  unreadMessages: 0,
  lastMessage: "oi",
  createdAt: new Date("2026-08-24T10:00:00Z"),
  updatedAt: new Date("2026-08-24T12:00:00Z"),
  contact: { id: 5, name: "Cliente", number: "5511999999999", profilePicUrl: null },
  whatsapp: CONEXAO_OFICIAL,
  tags: [],
  ...extra
});

const usuario = (extra: any = {}) => ({
  id: 10,
  name: "Ana",
  profilePicUrl: null,
  online: true,
  ...extra
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(Ticket.findAll).mockResolvedValue([]);
  mock(Message.findAll).mockResolvedValue([]);
  mock(User.findAll).mockResolvedValue([]);
});

const abrirPainel = () => PainelAoVivoService({ companyId: EMPRESA });

const coluna = (resposta: any, tipo: string, id: number | null = null) =>
  resposta.colunas.find(
    (c: any) => c.tipo === tipo && (id === null || c.id === id)
  );

describe("o recorte da consulta", () => {
  it("só traz pending e open — resolvido não é trabalho em andamento", async () => {
    await abrirPainel();

    const { where } = mock(Ticket.findAll).mock.calls[0][0];
    expect(where.companyId).toBe(EMPRESA);
    expect(where.status[Op.in]).toEqual(["pending", "open"]);
  });

  it("não pagina: o painel é um retrato do todo", async () => {
    await abrirPainel();

    const opcoes = mock(Ticket.findAll).mock.calls[0][0];
    expect(opcoes.limit).toBeUndefined();
    expect(opcoes.offset).toBeUndefined();
  });

  it("nunca entrega token nem sessão da conexão", async () => {
    await abrirPainel();

    const { include } = mock(Ticket.findAll).mock.calls[0][0];
    const conexao = include.find((i: any) => i.as === "whatsapp");
    expect(conexao.attributes).toEqual(["id", "name", "channel", "createdAt"]);
  });
});

describe("as colunas", () => {
  it("pendente vai para Pendentes mesmo com userId gravado", async () => {
    // Um atendimento em espera é da FILA, não de quem por acaso está em
    // `userId` — senão ele sumiria da fila e apareceria como já tratado.
    mock(User.findAll).mockResolvedValue([usuario()]);
    mock(Ticket.findAll).mockResolvedValue([
      ticket({ id: 1, status: "pending", userId: 10 })
    ]);

    const resposta = await abrirPainel();

    expect(coluna(resposta, "pending").total).toBe(1);
    expect(coluna(resposta, "usuario", 10).total).toBe(0);
  });

  it("aberto sem dono vai para Sem atendente", async () => {
    // É o caso da maioria: o eco da Coexistência aceita sem identidade.
    mock(Ticket.findAll).mockResolvedValue([
      ticket({ id: 1, status: "open", userId: null })
    ]);

    const resposta = await abrirPainel();

    expect(coluna(resposta, "semAtendente").total).toBe(1);
  });

  it("dono que não é usuário da empresa cai em Sem atendente", async () => {
    mock(User.findAll).mockResolvedValue([usuario({ id: 10 })]);
    mock(Ticket.findAll).mockResolvedValue([
      ticket({ id: 1, status: "open", userId: 999 })
    ]);

    const resposta = await abrirPainel();

    expect(coluna(resposta, "semAtendente").total).toBe(1);
    expect(resposta.colunas.some((c: any) => c.id === 999)).toBe(false);
  });

  it("usuário sem atendimento nenhum ganha coluna assim mesmo", async () => {
    // Coluna vazia responde "quem está livre agora", que é metade da pergunta
    // que traz alguém a este painel.
    mock(User.findAll).mockResolvedValue([usuario({ id: 10, name: "Ana" })]);

    const resposta = await abrirPainel();

    expect(coluna(resposta, "usuario", 10)).toMatchObject({
      nome: "Ana",
      total: 0,
      tickets: []
    });
  });

  it("Pendentes e Sem atendente vêm antes das pessoas, nessa ordem", async () => {
    mock(User.findAll).mockResolvedValue([usuario()]);

    const resposta = await abrirPainel();

    expect(resposta.colunas.map((c: any) => c.tipo)).toEqual([
      "pending",
      "semAtendente",
      "usuario"
    ]);
  });

  it("o total é o de atendimentos, não o de colunas", async () => {
    mock(User.findAll).mockResolvedValue([usuario(), usuario({ id: 11 })]);
    mock(Ticket.findAll).mockResolvedValue([
      ticket({ id: 1, status: "pending" }),
      ticket({ id: 2, status: "open", userId: 10 })
    ]);

    const resposta = await abrirPainel();

    expect(resposta.total).toBe(2);
  });
});

describe("a janela de 24h", () => {
  it("busca a última mensagem do cliente numa consulta só, em lote", async () => {
    // Um findOne por ticket seriam 457 consultas na maior empresa.
    mock(Ticket.findAll).mockResolvedValue([
      ticket({ id: 1 }),
      ticket({ id: 2, uuid: "uuid-2" })
    ]);
    mock(Message.findAll).mockResolvedValue([
      { ticketId: 1, ultima: new Date("2026-08-24T11:00:00Z") }
    ]);

    const resposta = await abrirPainel();

    expect(mock(Message.findAll)).toHaveBeenCalledTimes(1);
    const { where } = mock(Message.findAll).mock.calls[0][0];
    expect(where.companyId).toBe(EMPRESA);
    expect(where.fromMe).toBe(false);
    expect(where.ticketId[Op.in]).toEqual([1, 2]);

    const cards = coluna(resposta, "semAtendente").tickets;
    expect(cards[0].lastInboundAt).toEqual(new Date("2026-08-24T11:00:00Z"));
    // Sem mensagem recebida, nulo — nunca uma data inventada.
    expect(cards[1].lastInboundAt).toBeNull();
  });

  it("canal sem janela não é consultado nem recebe contagem", async () => {
    // Só a Cloud API da Meta tem janela; afirmar um bloqueio que não existe
    // seria pior do que não mostrar nada.
    mock(Ticket.findAll).mockResolvedValue([
      ticket({ id: 1, whatsapp: { id: 3, name: "Baileys", channel: "whatsapp" } })
    ]);

    const resposta = await abrirPainel();

    expect(mock(Message.findAll)).not.toHaveBeenCalled();
    expect(coluna(resposta, "semAtendente").tickets[0].lastInboundAt).toBeNull();
  });
});

describe("a prévia da última mensagem", () => {
  it("é cortada no backend, não na tela", async () => {
    // Média de 59 caracteres, mas o maior tem 1.525 — e o card mostra uma linha.
    const gigante = "a".repeat(500);
    mock(Ticket.findAll).mockResolvedValue([ticket({ lastMessage: gigante })]);

    const resposta = await abrirPainel();

    const previa = coluna(resposta, "semAtendente").tickets[0].lastMessage;
    expect(previa.length).toBe(121);
    expect(previa.endsWith("…")).toBe(true);
  });

  it("mensagem curta passa intacta, e vazia continua vazia", async () => {
    // Card em branco é a convenção para mídia sem legenda; inventar um rótulo
    // faria a mesma coisa aparecer de dois jeitos na mesma tela.
    mock(Ticket.findAll).mockResolvedValue([
      ticket({ id: 1, lastMessage: "ok" }),
      ticket({ id: 2, uuid: "uuid-2", lastMessage: "" })
    ]);

    const resposta = await abrirPainel();

    const cards = coluna(resposta, "semAtendente").tickets;
    expect(cards[0].lastMessage).toBe("ok");
    expect(cards[1].lastMessage).toBe("");
  });
});
