/*
 * Reabrir um atendimento fechado NÃO pode carregar o motivo do fechamento
 * anterior.
 *
 * O motivo descreve um encerramento que deixou de valer. Ficando na linha, um
 * atendimento EM ABERTO passa a exibir "Cliente não respondeu" no card e no
 * relatório — e quando ele for fechado de novo, por outro motivo, o primeiro
 * se perde sem deixar rastro.
 *
 * Medido na produção em 2026-08-20, no mesmo dia em que a lista de motivos
 * entrou no ar: três atendimentos estavam nesse estado.
 */
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn() }
}));
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
// `findOne`, e não `findByPk`: o serviço busca a conexão por `where: { id }`
// DEPOIS do ramo da reabertura, e sem este mock ele estoura ali — o teste
// falharia sem nada a ver com o que ele mede.
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findByPk: jest.fn() }
}));
jest.mock("../ShowTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../FindOrCreateATicketTrakingService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import FindOrCreateTicketService from "../FindOrCreateTicketService";
import Ticket from "../../../models/Ticket";
import Setting from "../../../models/Setting";
import Whatsapp from "../../../models/Whatsapp";
import ShowTicketService from "../ShowTicketService";

const mock = (fn: any) => fn as jest.Mock;

const contato: any = { id: 5, isGroup: false };

const ticketFechado = () => ({
  id: 77,
  status: "closed",
  whatsappId: 3,
  companyId: 1,
  contactId: 5,
  update: jest.fn().mockResolvedValue(undefined)
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(Setting.findOne).mockResolvedValue(null);
  mock(Whatsapp.findOne).mockResolvedValue(null);
    // `setDataValue` porque o serviço pendura nele a bandeira `nasceuAgora` — em
  // produção o ShowTicketService devolve um model do Sequelize, que a tem.
  mock(ShowTicketService).mockImplementation(async (id: any) => ({
    id,
    setDataValue: jest.fn()
  }));
});

describe("reabertura de um atendimento fechado", () => {
  it("limpa o motivo, o nome copiado e a observação junto com o status", async () => {
    const t = ticketFechado();
    mock(Ticket.findOne).mockResolvedValue(t);

    await FindOrCreateTicketService(contato, 3, 0, 1);

    const patch = t.update.mock.calls.find(
      (c: any[]) => c[0] && c[0].status === "pending"
    );
    expect(patch).toBeDefined();
    expect(patch[0]).toMatchObject({
      status: "pending",
      queueId: null,
      userId: null,
      closeReasonId: null,
      closeReason: null,
      closeNote: null
    });
  });

  it("os TRÊS campos saem juntos — meia ficha é pior que nenhuma", async () => {
    // O vínculo, o nome copiado no fechamento e a observação são uma
    // fotografia só; limpar um e deixar os outros deixa a linha num estado que
    // nenhuma tela sabe ler.
    const t = ticketFechado();
    mock(Ticket.findOne).mockResolvedValue(t);

    await FindOrCreateTicketService(contato, 3, 0, 1);

    const patch = t.update.mock.calls.find(
      (c: any[]) => c[0] && c[0].status === "pending"
    )[0];
    const campos = ["closeReasonId", "closeReason", "closeNote"];
    campos.forEach(campo => expect(patch).toHaveProperty(campo, null));
  });
});

describe("envio do agente num atendimento finalizado (manterFechado)", () => {
  it("não reabre: o ticket continua closed e não vai para a FixIA", async () => {
    const t = ticketFechado();
    mock(Ticket.findOne).mockResolvedValue(t);

    await FindOrCreateTicketService(contato, 3, 0, 1, undefined, { manterFechado: true });

    const reabriu = t.update.mock.calls.some(
      (c: any[]) => c[0] && c[0].status === "pending"
    );
    expect(reabriu).toBe(false);
    expect(Ticket.create).not.toHaveBeenCalled();
  });

  it("sem a opção (mensagem do cliente) continua reabrindo", async () => {
    const t = ticketFechado();
    mock(Ticket.findOne).mockResolvedValue(t);

    await FindOrCreateTicketService(contato, 3, -1, 1);

    const reabriu = t.update.mock.calls.some(
      (c: any[]) => c[0] && c[0].status === "pending"
    );
    expect(reabriu).toBe(true);
  });
});
