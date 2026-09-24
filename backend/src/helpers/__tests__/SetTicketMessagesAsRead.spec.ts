jest.mock("../GetTicketWbot", () => ({
  __esModule: true,
  default: jest.fn(() => Promise.reject(new Error("sem baileys")))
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

/*
 * Ler não é atualizar: o Kanban e a lista de atendimentos ordenam por
 * `updatedAt`, e abrir uma conversa fazia o card pular para o topo.
 */
it("zera o contador SEM mexer no updatedAt", async () => {
  const ticket: any = {
    id: 1,
    companyId: 1,
    unreadMessages: 3,
    update: jest.fn()
  };

  await SetTicketMessagesAsRead(ticket);

  expect(ticket.update).toHaveBeenCalledWith(
    { unreadMessages: 0 },
    { silent: true }
  );
});
