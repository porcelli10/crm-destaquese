/**
 * A marca `importedHistory` sai no momento em que o atendimento deixa de ser
 * só uma conversa importada do celular.
 *
 * Isto não é detalhe: enquanto ela estiver lá, o atendimento fica FORA dos
 * Relatórios e do Dashboard. Um ticket que nasceu do histórico e voltou a
 * conversar é atendimento de verdade, e o erro cresceria sozinho — um por
 * cliente que voltasse a escrever.
 */

jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn() }
}));
jest.mock("../../TicketServices/ShowTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketServices/FindOrCreateATicketTrakingService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findByPk: jest.fn() }
}));

import FindOrCreateTicketService from "../../TicketServices/FindOrCreateTicketService";
import Ticket from "../../../models/Ticket";
import ShowTicketService from "../../TicketServices/ShowTicketService";

const mock = (fn: any) => fn as jest.Mock;

const CONTATO = { id: 12 } as any;
const EMPRESA = 10;
const CONEXAO = 26;

const ticketFalso = (extra: any = {}) => ({
  id: 900,
  status: "closed",
  importedHistory: true,
  whatsappId: CONEXAO,
  update: jest.fn(),
  ...extra
});

beforeEach(() => {
  jest.clearAllMocks();
  /*
   * `setDataValue` porque o serviço pendura nele a bandeira `nasceuAgora` — em
   * produção o `ShowTicketService` devolve um model do Sequelize, que a tem.
   * Mesma correção já aplicada no `FindOrCreateTicketService.reabertura.spec`.
   */
  mock(ShowTicketService).mockImplementation(async (id: number) => ({
    id,
    setDataValue: jest.fn()
  }));
});

describe("mensagem real chegando num atendimento importado", () => {
  it("apaga a marca de importado", async () => {
    const t = ticketFalso();
    mock(Ticket.findOne).mockResolvedValue(t);

    await FindOrCreateTicketService(CONTATO, CONEXAO, 1, EMPRESA);

    const primeiroUpdate = t.update.mock.calls[0][0];
    expect(primeiroUpdate.importedHistory).toBe(false);
  });

  it("vale também para atendimento que já estava aberto", async () => {
    const t = ticketFalso({ status: "open", importedHistory: false });
    mock(Ticket.findOne).mockResolvedValue(t);

    await FindOrCreateTicketService(CONTATO, CONEXAO, 1, EMPRESA);

    expect(t.update.mock.calls[0][0].importedHistory).toBe(false);
  });

  it("a reabertura do fechado continua acontecendo", async () => {
    const t = ticketFalso();
    mock(Ticket.findOne).mockResolvedValue(t);

    await FindOrCreateTicketService(CONTATO, CONEXAO, 1, EMPRESA);

    // Segundo update: o que reabre em "pending".
    expect(t.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: "pending" })
    );
  });
});
