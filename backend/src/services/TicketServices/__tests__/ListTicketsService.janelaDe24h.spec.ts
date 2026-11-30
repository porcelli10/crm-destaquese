jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findAndCountAll: jest.fn(), findAll: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Queue", () => ({ __esModule: true, default: {} }));
// Sem conexão padrão: o recorte por conexão do atendente não entra.
jest.mock("../../../models/User", () => ({
  __esModule: true,
  default: { findByPk: jest.fn().mockResolvedValue(null) }
}));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: {} }));
jest.mock("../../UserServices/ShowUserService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import { Op } from "sequelize";

import ListTicketsService from "../ListTicketsService";
import Ticket from "../../../models/Ticket";
import TicketTag from "../../../models/TicketTag";
import Message from "../../../models/Message";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 9;

/**
 * Um ticket como o Sequelize o entrega: com `setDataValue`, que é por onde os
 * campos calculados (etiquetas, `lastInboundAt`) entram na resposta.
 */
const ticketFalso = (id: number, channel: string | null) => {
  const calculados: Record<string, any> = {};
  return {
    id,
    whatsapp: channel ? { id: 1, name: "Conexão", channel } : null,
    setDataValue: (chave: string, valor: any) => {
      calculados[chave] = valor;
    },
    calculados
  };
};

const listar = () =>
  ListTicketsService({
    companyId: EMPRESA,
    userId: 1,
    queueIds: [],
    showAll: "true"
  } as any);

beforeEach(() => {
  jest.clearAllMocks();
  mock(TicketTag.findAll).mockResolvedValue([]);
  mock(Message.findAll).mockResolvedValue([]);
});

describe("a base da janela de 24h no card", () => {
  it("carimba `lastInboundAt` com a última mensagem do cliente", async () => {
    const oficial = ticketFalso(100, "official");
    mock(Ticket.findAndCountAll).mockResolvedValue({
      count: 1,
      rows: [oficial]
    });
    mock(Message.findAll).mockResolvedValue([
      { ticketId: 100, ultima: new Date("2026-08-26T12:00:00Z") }
    ]);

    await listar();

    expect(oficial.calculados.lastInboundAt).toEqual(
      new Date("2026-08-26T12:00:00Z")
    );
  });

  /*
   * Ticket sem nenhuma mensagem recebida fica NULO, e não com a data de hoje:
   * `estadoDaJanela(null)` devolve "sem", e a bolinha não aparece. Um instante
   * inventado afirmaria uma janela aberta que ninguém contou.
   */
  it("quem nunca recebeu mensagem do cliente fica nulo", async () => {
    const semEntrada = ticketFalso(101, "official");
    const comEntrada = ticketFalso(102, "official");
    mock(Ticket.findAndCountAll).mockResolvedValue({
      count: 2,
      rows: [semEntrada, comEntrada]
    });
    mock(Message.findAll).mockResolvedValue([
      { ticketId: 102, ultima: new Date("2026-08-26T12:00:00Z") }
    ]);

    await listar();

    expect(semEntrada.calculados.lastInboundAt).toBeNull();
    expect(comEntrada.calculados.lastInboundAt).not.toBeNull();
  });

  /*
   * A janela só existe no canal oficial. Consultar a última entrada dos outros
   * seria varrer `Messages` para alimentar um indicador que nunca é desenhado.
   */
  it("não consulta nada quando nenhum atendimento tem janela", async () => {
    mock(Ticket.findAndCountAll).mockResolvedValue({
      count: 2,
      rows: [ticketFalso(200, "uazapi"), ticketFalso(201, null)]
    });

    await listar();

    expect(Message.findAll).not.toHaveBeenCalled();
  });

  /*
   * EM LOTE, e não um `findOne` por ticket como faz o
   * `ShowTicketFromUUIDService` — que está certo para UM atendimento e aqui
   * seriam 40 consultas por página.
   */
  it("uma consulta só, com todos os ids do canal oficial", async () => {
    mock(Ticket.findAndCountAll).mockResolvedValue({
      count: 3,
      rows: [
        ticketFalso(300, "official"),
        ticketFalso(301, "uazapi"),
        ticketFalso(302, "official")
      ]
    });

    await listar();

    expect(Message.findAll).toHaveBeenCalledTimes(1);

    const { where } = mock(Message.findAll).mock.calls[0][0];
    expect(where.ticketId).toEqual({ [Op.in]: [300, 302] });
    // `fromMe: false` porque quem reinicia a janela é o CLIENTE — a nossa
    // resposta não compra mais 24h.
    expect(where.fromMe).toBe(false);
    // O `companyId` é a primeira coluna do índice `idx_ms_company_id_ticket_id`.
    expect(where.companyId).toBe(EMPRESA);
  });
});
