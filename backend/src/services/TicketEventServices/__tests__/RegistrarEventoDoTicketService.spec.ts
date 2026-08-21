jest.mock("../../../models/TicketEvent", () => ({
  __esModule: true,
  default: { create: jest.fn(), findByPk: jest.fn() }
}));
jest.mock("../../../libs/socket", () => ({
  __esModule: true,
  getIO: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  __esModule: true,
  logger: { warn: jest.fn(), debug: jest.fn(), info: jest.fn() }
}));

import RegistrarEventoDoTicketService from "../RegistrarEventoDoTicketService";
import TicketEvent from "../../../models/TicketEvent";
import { getIO } from "../../../libs/socket";
import { logger } from "../../../utils/logger";

const mock = (fn: any) => fn as jest.Mock;

const TICKET = 38257;
const EMPRESA = 9;

/** Captura o payload emitido, que é onde mora a informação. */
const salaEmitida: any = { to: jest.fn(), emit: jest.fn() };

beforeEach(() => {
  jest.clearAllMocks();
  salaEmitida.to = jest.fn(() => salaEmitida);
  salaEmitida.emit = jest.fn();
  mock(getIO).mockReturnValue(salaEmitida);
  mock(TicketEvent.create).mockResolvedValue({ id: 1 });
  mock(TicketEvent.findByPk).mockResolvedValue({ id: 1, type: "accepted" });
});

describe("registrar evento do ticket", () => {
  it("grava o acontecimento com autor e fotografia", async () => {
    await RegistrarEventoDoTicketService({
      ticketId: TICKET,
      companyId: EMPRESA,
      type: "transferred",
      userId: 7,
      payload: { fromUserName: "Ana", toUserName: "Bruno" }
    });

    expect(mock(TicketEvent.create)).toHaveBeenCalledWith(
      expect.objectContaining({
        ticketId: TICKET,
        companyId: EMPRESA,
        type: "transferred",
        userId: 7,
        payload: { fromUserName: "Ana", toUserName: "Bruno" }
      })
    );
  });

  /*
   * Sem pessoa por trás é um caso NORMAL — o fechamento por inatividade, a
   * automação do Kanban e a API externa movem card sem ninguém clicar. Tem de
   * virar NULO no banco, não `undefined`: a tela lê nulo como "o sistema" e
   * escreve a frase sem nome, em vez de chutar um.
   */
  it("sem autor grava nulo, nunca undefined", async () => {
    await RegistrarEventoDoTicketService({
      ticketId: TICKET,
      companyId: EMPRESA,
      type: "column_changed"
    });

    const gravado = mock(TicketEvent.create).mock.calls[0][0];
    expect(gravado.userId).toBeNull();
    expect(gravado.payload).toBeNull();
  });

  it("avisa a conversa aberta, com o evento no payload", async () => {
    await RegistrarEventoDoTicketService({
      ticketId: TICKET,
      companyId: EMPRESA,
      type: "accepted",
      userId: 3
    });

    expect(salaEmitida.emit).toHaveBeenCalledWith(
      `company-${EMPRESA}-ticketEvent`,
      expect.objectContaining({
        action: "create",
        event: expect.objectContaining({ id: 1 })
      })
    );
  });

  /*
   * A razão de existir do try/catch, e o teste que impede alguém de "limpar"
   * ele: este serviço é chamado no meio de transferir, finalizar e arrastar
   * card. Um erro ao ANOTAR o que aconteceu não pode desfazer o que aconteceu
   * — o atendente veria um botão que não funciona por causa de um registro.
   */
  it("falha ao gravar não derruba quem chamou", async () => {
    mock(TicketEvent.create).mockRejectedValue(new Error("banco fora"));

    const resultado = await RegistrarEventoDoTicketService({
      ticketId: TICKET,
      companyId: EMPRESA,
      type: "closed"
    });

    expect(resultado).toBeNull();
    expect(mock(logger.warn)).toHaveBeenCalled();
  });

  /*
   * Script de linha de comando não tem socket.io inicializado — `getIO()`
   * lança "Socket IO not initialized". A gravação vale do mesmo jeito, e quem
   * estiver com a tela aberta vê no F5.
   */
  it("sem socket, o evento continua gravado", async () => {
    mock(getIO).mockImplementation(() => {
      throw new Error("Socket IO not initialized");
    });

    const resultado = await RegistrarEventoDoTicketService({
      ticketId: TICKET,
      companyId: EMPRESA,
      type: "accepted"
    });

    expect(mock(TicketEvent.create)).toHaveBeenCalled();
    expect(resultado).not.toBeNull();
  });
});
