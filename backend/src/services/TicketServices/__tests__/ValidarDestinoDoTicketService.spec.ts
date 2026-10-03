jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Queue", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/User", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));

import Whatsapp from "../../../models/Whatsapp";
import Queue from "../../../models/Queue";
import User from "../../../models/User";
import Validar from "../ValidarDestinoDoTicketService";

const mock = (fn: any) => fn as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mock(Whatsapp.findOne).mockResolvedValue({ id: 7 });
  mock(Queue.findOne).mockResolvedValue({ id: 3 });
  mock(User.findByPk).mockResolvedValue({ id: 9, companyId: 1, super: false });
});

describe("ValidarDestinoDoTicketService", () => {
  it("passa quando conexão, fila e atendente são da empresa", async () => {
    await expect(
      Validar({ companyId: 1, whatsappId: 7, queueId: 3, userId: 9 })
    ).resolves.toBeUndefined();

    expect(mock(Whatsapp.findOne).mock.calls[0][0].where).toEqual({
      id: 7,
      companyId: 1
    });
  });

  it("não consulta nada para o que não veio no corpo", async () => {
    await Validar({ companyId: 1, userId: null, queueId: undefined });

    expect(mock(Whatsapp.findOne)).not.toHaveBeenCalled();
    expect(mock(Queue.findOne)).not.toHaveBeenCalled();
    expect(mock(User.findByPk)).not.toHaveBeenCalled();
  });

  it("recusa conexão de outra empresa", async () => {
    mock(Whatsapp.findOne).mockResolvedValue(null);

    await expect(Validar({ companyId: 1, whatsappId: 99 })).rejects.toMatchObject(
      { message: "ERR_NO_WAPP_FOUND" }
    );
  });

  it("recusa fila de outra empresa", async () => {
    mock(Queue.findOne).mockResolvedValue(null);

    await expect(Validar({ companyId: 1, queueId: 99 })).rejects.toMatchObject({
      message: "ERR_QUEUE_NOT_FOUND"
    });
  });

  it("recusa atendente de outra empresa, mas aceita o super em visita", async () => {
    mock(User.findByPk).mockResolvedValue({ id: 50, companyId: 2, super: false });
    await expect(Validar({ companyId: 1, userId: 50 })).rejects.toMatchObject({
      message: "ERR_NO_USER_FOUND"
    });

    mock(User.findByPk).mockResolvedValue({ id: 1, companyId: 2, super: true });
    await expect(Validar({ companyId: 1, userId: 1 })).resolves.toBeUndefined();
  });
});
