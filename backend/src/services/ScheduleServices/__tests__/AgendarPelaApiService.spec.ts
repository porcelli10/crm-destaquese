/*
 * O agente de IA agenda a mensagem do cliente da conversa (Py Play
 * 28/10: "saio às 17:30 — pode me enviar o link esse horário?").
 *
 * Trava: o atendimento é o da última mensagem RECEBIDA; o que nasce pela API
 * tem `userId` nulo; repetir não duplica; e o cancelamento só apaga os da API.
 */
jest.mock("../../../models/Contact", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Schedule", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), create: jest.fn(), destroy: jest.fn() }
}));

import { Op } from "sequelize";
import { agendarPelaApi, cancelarPelaApi } from "../AgendarPelaApiService";
import Contact from "../../../models/Contact";
import Ticket from "../../../models/Ticket";
import Message from "../../../models/Message";
import Schedule from "../../../models/Schedule";

const mock = (fn: any) => fn as jest.Mock;

const AGORA = new Date("2026-10-28T19:40:00Z"); // 16:40 em Brasília
const AS_1730 = "2026-10-28T17:30:00-03:00";
const LINK = "Oi Beatriz, chegou o horário combinado. Aqui está o link: https://payjoy.com/x";

const pedido = (extra: any = {}) => ({
  companyId: 73,
  telefone: "5561992645300",
  texto: LINK,
  enviarEm: AS_1730,
  agora: AGORA,
  ...extra
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(Contact.findOne).mockResolvedValue({ id: 408000 });
  mock(Ticket.findAll).mockResolvedValue([{ id: 178691 }, { id: 150000 }]);
  mock(Message.findOne).mockResolvedValue({ ticketId: 150000 });
  mock(Schedule.findAll).mockResolvedValue([]);
  mock(Schedule.create).mockImplementation(async (d: any) => ({ id: 91, ...d }));
});

describe("agendar pela API", () => {
  it("agenda no atendimento da última mensagem RECEBIDA, com userId nulo e PENDENTE", async () => {
    const r = await agendarPelaApi(pedido());

    expect(r).toEqual({ ok: true, id: 91, enviarEm: "2026-10-28T20:30:00.000Z", jaExistia: false, substituidos: 0 });
    expect(Schedule.destroy).not.toHaveBeenCalled();
    const criado = mock(Schedule.create).mock.calls[0][0];
    expect(criado).toMatchObject({
      body: LINK,
      contactId: 408000,
      companyId: 73,
      ticketId: 150000,
      userId: null,
      status: "PENDENTE"
    });
    expect(new Date(criado.sendAt).toISOString()).toBe("2026-10-28T20:30:00.000Z");
  });

  it("procura o contato em todas as grafias do 9º dígito, só na empresa do token", async () => {
    await agendarPelaApi(pedido({ telefone: "+55 (61) 9264-5300" }));

    const onde = mock(Contact.findOne).mock.calls[0][0].where;
    expect(onde.companyId).toBe(73);
    const grafias = onde.number[Op.in] as string[];
    expect(grafias).toEqual(expect.arrayContaining(["556192645300", "5561992645300"]));
  });

  it("sem mensagem recebida, usa o atendimento mais recente", async () => {
    mock(Message.findOne).mockResolvedValue(null);
    await agendarPelaApi(pedido());
    expect(mock(Schedule.create).mock.calls[0][0].ticketId).toBe(178691);
  });

  it("mesmo texto e horário a menos de 5 min de um pendente da API: devolve o que existe", async () => {
    mock(Schedule.findAll).mockResolvedValue([
      { id: 77, body: LINK, sendAt: new Date("2026-10-28T20:32:00Z") }
    ]);

    const r = await agendarPelaApi(pedido());

    expect(r).toEqual({ ok: true, id: 77, enviarEm: "2026-10-28T20:32:00.000Z", jaExistia: true, substituidos: 0 });
    expect(Schedule.create).not.toHaveBeenCalled();
    expect(mock(Schedule.findAll).mock.calls[0][0].where).toMatchObject({ userId: null, status: "PENDENTE" });
  });

  it("agendar de novo (outro texto ou outro horário) SUBSTITUI o pendente da API", async () => {
    mock(Schedule.findAll).mockResolvedValue([
      { id: 77, body: "O mesmo link com outras palavras", sendAt: new Date("2026-10-28T20:30:00Z") },
      { id: 78, body: LINK, sendAt: new Date("2026-10-28T23:00:00Z") }
    ]);
    mock(Schedule.destroy).mockResolvedValue(2);

    const r = await agendarPelaApi(pedido());

    expect(r).toMatchObject({ ok: true, id: 91, jaExistia: false, substituidos: 2 });
    expect(Object.getOwnPropertySymbols(mock(Schedule.destroy).mock.calls[0][0].where.id).length).toBe(1);
    expect(mock(Schedule.destroy).mock.calls[0][0].where.id[Op.in]).toEqual([77, 78]);
  });

  it.each([
    ["sem fuso", { enviarEm: "2026-10-28T17:30:00" }, "horario_invalido"],
    ["lixo", { enviarEm: "amanhã cedo-03:00" }, "horario_invalido"],
    ["no passado", { enviarEm: "2026-10-28T16:00:00-03:00" }, "horario_passado"],
    ["menos de 1 min", { enviarEm: "2026-10-28T16:40:30-03:00" }, "horario_passado"],
    ["mais de 30 dias", { enviarEm: "2026-12-28T17:30:00-03:00" }, "horario_longe"],
    ["texto curto", { texto: " ok " }, "texto_obrigatorio"],
    ["sem telefone", { telefone: "" }, "telefone_obrigatorio"]
  ])("recusa %s", async (_nome, extra, motivo) => {
    const r = await agendarPelaApi(pedido(extra));
    expect(r).toMatchObject({ ok: false, motivo });
    expect(Schedule.create).not.toHaveBeenCalled();
  });

  it("telefone sem conversa no CRM", async () => {
    mock(Contact.findOne).mockResolvedValue(null);
    expect(await agendarPelaApi(pedido())).toMatchObject({ ok: false, motivo: "contato_nao_encontrado" });
  });

  it("contato sem atendimento", async () => {
    mock(Ticket.findAll).mockResolvedValue([]);
    expect(await agendarPelaApi(pedido())).toMatchObject({ ok: false, motivo: "sem_atendimento" });
  });
});

describe("cancelar pela API", () => {
  it("apaga só os PENDENTES que a API criou (userId nulo) para o contato", async () => {
    mock(Schedule.destroy).mockResolvedValue(1);

    const r = await cancelarPelaApi({ companyId: 73, telefone: "5561992645300" });

    expect(r).toEqual({ ok: true, cancelados: 1 });
    expect(mock(Schedule.destroy).mock.calls[0][0].where).toEqual({
      companyId: 73,
      contactId: 408000,
      userId: null,
      status: "PENDENTE",
      sentAt: null
    });
  });

  it("contato que não existe: nada a cancelar, sem erro", async () => {
    mock(Contact.findOne).mockResolvedValue(null);
    expect(await cancelarPelaApi({ companyId: 73, telefone: "5561992645300" })).toEqual({ ok: true, cancelados: 0 });
    expect(Schedule.destroy).not.toHaveBeenCalled();
  });
});
