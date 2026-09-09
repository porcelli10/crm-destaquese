/*
 * Quem falou por último, mantido no CreateMessageService.
 *
 * O que estes testes protegem: o card do Kanban acende "sem resposta" a partir
 * de `Tickets.lastMessageFromMe`, e este serviço é o ÚNICO lugar que o
 * escreve. Se ele parar de escrever, ou escrever o valor errado, o aviso
 * mente — e mente calado, porque nada no `tsc` nem na tela acusa.
 */

jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { upsert: jest.fn(), findByPk: jest.fn() }
}));

jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: {} }));

jest.mock("../../../libs/socket", () => ({
  getIO: jest.fn(() => ({
    to: jest.fn().mockReturnThis(),
    emit: jest.fn()
  }))
}));

jest.mock("../../../libs/salasDeSocket", () => ({
  salaDeFila: jest.fn(() => "sala")
}));

jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import CreateMessageService from "../CreateMessageService";
import Message from "../../../models/Message";
import { logger } from "../../../utils/logger";

const anyMessage = Message as any;

/** Monta a mensagem que o `findByPk` devolve, com o ticket pendurado. */
const montarMensagem = (lastMessageFromMe: boolean | null) => {
  const ticket = {
    id: 42,
    status: "open",
    companyId: 1,
    queueId: null,
    lastMessageFromMe,
    update: jest.fn().mockResolvedValue(undefined)
  };
  return {
    id: "wamid.X",
    ticketId: 42,
    queueId: 1,
    ticket,
    update: jest.fn().mockResolvedValue(undefined)
  };
};

const chamar = (fromMe: boolean | undefined, atual: boolean | null) => {
  const msg = montarMensagem(atual);
  anyMessage.findByPk.mockResolvedValue(msg);
  return CreateMessageService({
    messageData: { id: "wamid.X", ticketId: 42, body: "oi", fromMe },
    companyId: 1
  }).then(() => msg.ticket);
};

beforeEach(() => {
  jest.clearAllMocks();
  anyMessage.upsert.mockResolvedValue(undefined);
});

describe("CreateMessageService — lastMessageFromMe", () => {
  it("mensagem do CLIENTE grava false", async () => {
    const ticket = await chamar(false, null);
    expect(ticket.update).toHaveBeenCalledWith(
      { lastMessageFromMe: false },
      expect.anything()
    );
  });

  it("mensagem NOSSA grava true — é isso que apaga o aviso do card", async () => {
    const ticket = await chamar(true, false);
    expect(ticket.update).toHaveBeenCalledWith(
      { lastMessageFromMe: true },
      expect.anything()
    );
  });

  it("`fromMe` ausente conta como do cliente, nunca como nossa", async () => {
    // Errar para este lado deixa um card aceso à toa; errar para o outro
    // esconde um cliente esperando, que é o que o aviso existe para mostrar.
    const ticket = await chamar(undefined, null);
    expect(ticket.update).toHaveBeenCalledWith(
      { lastMessageFromMe: false },
      expect.anything()
    );
  });

  it("é SILENT: `updatedAt` é de quem grava o lastMessage, não deste toque", async () => {
    // A lista de atendimentos ordena por `updatedAt`. Um segundo carimbo aqui
    // seria carona numa ordenação que já tem dono.
    const ticket = await chamar(false, null);
    expect(ticket.update).toHaveBeenCalledWith(expect.anything(), {
      silent: true
    });
  });

  it("NÃO escreve quando o valor não muda", async () => {
    // Uma rajada do cliente no mesmo sentido não pode custar um UPDATE cada.
    const ticket = await chamar(false, false);
    expect(ticket.update).not.toHaveBeenCalled();
  });

  it("falhar ao anotar NÃO derruba a mensagem já gravada", async () => {
    const msg = montarMensagem(null);
    msg.ticket.update.mockRejectedValue(new Error("banco fora"));
    anyMessage.findByPk.mockResolvedValue(msg);

    await expect(
      CreateMessageService({
        messageData: { id: "wamid.X", ticketId: 42, body: "oi", fromMe: false },
        companyId: 1
      })
    ).resolves.toBe(msg);

    expect(logger.error).toHaveBeenCalled();
  });
});
