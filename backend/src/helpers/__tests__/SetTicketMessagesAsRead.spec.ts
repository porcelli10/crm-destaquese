jest.mock("../../libs/wbot", () => ({
  getWbot: jest.fn(() => {
    throw new Error("ERR_WAPP_NOT_INITIALIZED");
  })
}));
jest.mock("../../models/Message", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), update: jest.fn() }
}));
jest.mock("../../libs/socket", () => ({
  getIO: () => ({ to: () => ({ emit: jest.fn() }) })
}));
jest.mock("../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import SetTicketMessagesAsRead from "../SetTicketMessagesAsRead";
import Message from "../../models/Message";
import { getWbot } from "../../libs/wbot";
import { logger } from "../../utils/logger";

beforeEach(() => jest.clearAllMocks());

/*
 * Ler não é atualizar: o Kanban e a lista de atendimentos ordenam por
 * `updatedAt`, e abrir uma conversa fazia o card pular para o topo.
 */
it("zera o contador SEM mexer no updatedAt", async () => {
  const ticket: any = {
    id: 1,
    companyId: 1,
    whatsappId: 5,
    unreadMessages: 3,
    update: jest.fn()
  };

  await SetTicketMessagesAsRead(ticket);

  expect(ticket.update).toHaveBeenCalledWith(
    { unreadMessages: 0, viewedAt: null },
    { silent: true }
  );
});

/*
 * "Visualizou e não respondeu": abrir com o cliente esperando (a última
 * mensagem é dele) liga o relógio que acende o badge de novo depois do prazo.
 * Com a última fala nossa, ou desconhecida (nulo), não liga.
 */
it("liga o relógio só quando a última mensagem é do cliente e havia não lida", async () => {
  const esperando: any = { id: 1, companyId: 1, lastMessageFromMe: false, unreadMessages: 2, update: jest.fn() };
  await SetTicketMessagesAsRead(esperando);
  expect(esperando.update.mock.calls[0][0].viewedAt).toBeInstanceOf(Date);

  const desconhecido: any = { id: 2, companyId: 1, lastMessageFromMe: null, unreadMessages: 2, update: jest.fn() };
  await SetTicketMessagesAsRead(desconhecido);
  expect(desconhecido.update.mock.calls[0][0].viewedAt).toBeNull();
});

/*
 * Página 2 da conversa, ou reabrir depois de "Marcar como lida": o contador já
 * estava zerado, e o relógio não pode ser religado nem desligado.
 */
it("contador já zerado não mexe no relógio", async () => {
  const ticket: any = { id: 3, companyId: 1, lastMessageFromMe: false, unreadMessages: 0, update: jest.fn() };
  await SetTicketMessagesAsRead(ticket);
  expect(ticket.update.mock.calls[0][0]).toEqual({ unreadMessages: 0 });
});

/*
 * Sem sessão Baileys (canal oficial, Instagram, uazapi) o `Messages.read`
 * nunca era gravado, porque a exceção da sessão pulava o UPDATE.
 */
it("marca as mensagens como lidas mesmo sem sessão Baileys, sem aviso", async () => {
  const ticket: any = { id: 7, companyId: 2, whatsappId: 5, update: jest.fn() };

  await SetTicketMessagesAsRead(ticket);

  expect(Message.update).toHaveBeenCalledWith(
    { read: true },
    expect.objectContaining({
      where: { companyId: 2, ticketId: 7, read: false },
      silent: true
    })
  );
  expect(Message.findAll).not.toHaveBeenCalled();
  expect(logger.warn).not.toHaveBeenCalled();
});

it("ticket sem conexão não procura sessão nem ganha conexão", async () => {
  const ticket: any = { id: 8, companyId: 2, whatsappId: null, update: jest.fn() };

  await SetTicketMessagesAsRead(ticket);

  expect(getWbot).not.toHaveBeenCalled();
  expect(ticket.update).toHaveBeenCalledTimes(1);
  expect(Message.update).toHaveBeenCalled();
});
