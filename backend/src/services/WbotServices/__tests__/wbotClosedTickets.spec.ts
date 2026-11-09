/*
 * O fechamento automático por inatividade.
 *
 * Ele roda a cada minuto, para TODAS as empresas, e encerra atendimento de
 * cliente sem que ninguém peça — errar aqui fecha conversa viva, ou deixa a
 * fila entupindo de novo. O que este arquivo trava:
 *
 * - o prazo é em MINUTOS (a tela promete isso; o comentário antigo dizia horas);
 * - `pending` entra na varredura, senão a aba FixIA nunca se limpa;
 * - o encerramento passa pelo `UpdateTicketService`, que é quem dispara o
 *   `ticket.closed` e retoma o agente de IA;
 * - sem conexão com prazo, o job nem toca na tabela de atendimentos.
 */
jest.mock("../../TicketServices/UpdateTicketService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ ticket: { status: "closed" } }))
}));
jest.mock("../SendWhatsAppMessage", () => ({
  __esModule: true,
  default: jest.fn(async () => ({}))
}));
jest.mock("../../../helpers/Mustache", () => ({
  __esModule: true,
  default: jest.fn((corpo: string) => corpo)
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: {} }));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import { ClosedAllOpenTickets } from "../wbotClosedTickets";
import UpdateTicketService from "../../TicketServices/UpdateTicketService";
import SendWhatsAppMessage from "../SendWhatsAppMessage";
import Ticket from "../../../models/Ticket";
import Whatsapp from "../../../models/Whatsapp";
import TicketTag from "../../../models/TicketTag";

const fechar = UpdateTicketService as unknown as jest.Mock;
const enviar = SendWhatsAppMessage as unknown as jest.Mock;
const buscarTickets = (Ticket as any).findAll as jest.Mock;
const buscarConexoes = (Whatsapp as any).findAll as jest.Mock;
const buscarEtiquetas = (TicketTag as any).findAll as jest.Mock;

const minutosAtras = (n: number) => new Date(Date.now() - n * 60 * 1000);

const ticketFake = (over: any = {}) => ({
  id: 1,
  status: "pending",
  whatsappId: 19,
  isGroup: false,
  updatedAt: minutosAtras(600),
  $get: jest.fn(async () => ({ name: "Cliente" })),
  ...over
});

describe("ClosedAllOpenTickets", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    buscarConexoes.mockResolvedValue([
      { id: 19, expiresTicket: 120, expiresInactiveMessage: "" }
    ]);
    buscarTickets.mockResolvedValue([]);
    buscarEtiquetas.mockResolvedValue([]);
  });

  it("sem conexão com prazo, nem consulta os atendimentos", async () => {
    // O atalho que mantém o job barato: ele roda de minuto em minuto para
    // todas as empresas, e hoje nenhuma tem prazo configurado.
    buscarConexoes.mockResolvedValue([
      { id: 19, expiresTicket: 0, expiresInactiveMessage: "" }
    ]);

    await ClosedAllOpenTickets(9);

    expect(buscarTickets).not.toHaveBeenCalled();
    expect(fechar).not.toHaveBeenCalled();
  });

  it("varre PENDING além de OPEN — é o que limpa a aba FixIA", async () => {
    await ClosedAllOpenTickets(9);

    const where = buscarTickets.mock.calls[0][0].where;
    const status = where.status[Object.getOwnPropertySymbols(where.status)[0]];
    expect(status).toEqual(expect.arrayContaining(["open", "pending"]));
  });

  it("encerra o atendimento parado além do prazo", async () => {
    buscarTickets.mockResolvedValue([ticketFake({ id: 55 })]);

    await ClosedAllOpenTickets(9);

    expect(fechar).toHaveBeenCalledWith(
      expect.objectContaining({
        ticketId: 55,
        companyId: 9,
        ticketData: { status: "closed" }
      })
    );
  });

  it("NÃO encerra o que teve movimento dentro do prazo", async () => {
    // 30 min de parado contra um prazo de 120: a conversa ainda está viva.
    buscarTickets.mockResolvedValue([
      ticketFake({ updatedAt: minutosAtras(30) })
    ]);

    await ClosedAllOpenTickets(9);

    expect(fechar).not.toHaveBeenCalled();
  });

  /*
   * A tela diz "Encerrar chats abertos após x minutos". O código antigo tinha
   * um comentário dizendo "horas" enquanto fazia setMinutes — quem configurasse
   * pela doc erraria por 60x, para o lado de fechar conversa viva.
   */
  it("o prazo é em MINUTOS", async () => {
    buscarConexoes.mockResolvedValue([
      { id: 19, expiresTicket: 90, expiresInactiveMessage: "" }
    ]);
    buscarTickets.mockResolvedValue([
      ticketFake({ id: 7, updatedAt: minutosAtras(100) }),
      ticketFake({ id: 8, updatedAt: minutosAtras(80) })
    ]);

    await ClosedAllOpenTickets(9);

    expect(fechar).toHaveBeenCalledTimes(1);
    expect(fechar.mock.calls[0][0].ticketId).toBe(7);
  });

  it("avisa o cliente quando há mensagem de inatividade, antes de encerrar", async () => {
    buscarConexoes.mockResolvedValue([
      { id: 19, expiresTicket: 120, expiresInactiveMessage: "Encerrando por inatividade" }
    ]);
    buscarTickets.mockResolvedValue([ticketFake()]);

    await ClosedAllOpenTickets(9);

    expect(enviar).toHaveBeenCalledTimes(1);
    expect(fechar).toHaveBeenCalledTimes(1);
  });

  it("sem mensagem configurada, não fala com o cliente", async () => {
    buscarTickets.mockResolvedValue([ticketFake()]);

    await ClosedAllOpenTickets(9);

    expect(enviar).not.toHaveBeenCalled();
    expect(fechar).toHaveBeenCalledTimes(1);
  });

  it("falha ao avisar NÃO impede o encerramento", async () => {
    // Com a janela de 24h fechada o envio é recusado. Deixar isso subir
    // manteria o atendimento na fila justamente por não ter dado para avisar.
    buscarConexoes.mockResolvedValue([
      { id: 19, expiresTicket: 120, expiresInactiveMessage: "tchau" }
    ]);
    buscarTickets.mockResolvedValue([ticketFake()]);
    enviar.mockRejectedValueOnce(new Error("janela de 24h fechada"));

    await ClosedAllOpenTickets(9);

    expect(fechar).toHaveBeenCalledTimes(1);
  });

  it("um atendimento que falha não derruba os seguintes", async () => {
    buscarTickets.mockResolvedValue([
      ticketFake({ id: 1 }),
      ticketFake({ id: 2 }),
      ticketFake({ id: 3 })
    ]);
    fechar.mockRejectedValueOnce(new Error("banco fora"));

    await ClosedAllOpenTickets(9);

    expect(fechar).toHaveBeenCalledTimes(3);
  });

  it("não varre grupo", async () => {
    await ClosedAllOpenTickets(9);

    expect(buscarTickets.mock.calls[0][0].where.isGroup).toBe(false);
  });

  /*
   * RC Tech, 07–09/11: a IA transferia no sábado fora do expediente, ninguém
   * respondia em 24h e o job fechava — o chamado sumia da aba Suporte e a
   * equipe o achava em "Resolvidos" na segunda.
   */
  it("NÃO encerra o que está no Suporte esperando a equipe", async () => {
    buscarTickets.mockResolvedValue([
      ticketFake({ id: 10 }),
      ticketFake({ id: 11 })
    ]);
    buscarEtiquetas.mockResolvedValue([
      { ticketId: 10, tag: { name: " Suporte " } },
      { ticketId: 11, tag: { name: "Orçamento enviado" } }
    ]);

    await ClosedAllOpenTickets(9);

    expect(fechar).toHaveBeenCalledTimes(1);
    expect(fechar.mock.calls[0][0].ticketId).toBe(11);
  });

  it("nada vencido: nem consulta as etiquetas", async () => {
    buscarTickets.mockResolvedValue([ticketFake({ updatedAt: minutosAtras(30) })]);

    await ClosedAllOpenTickets(9);

    expect(buscarEtiquetas).not.toHaveBeenCalled();
  });
});
