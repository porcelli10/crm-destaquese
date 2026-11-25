jest.mock("../../../models/ServiceOrder", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn() }
}));
jest.mock("../../../models/ServiceOrderItem", () => ({
  __esModule: true,
  default: { bulkCreate: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/User", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../PublicServiceOrderService", () => ({
  __esModule: true,
  gerarToken: () => "token"
}));
jest.mock("../helpers", () => ({
  __esModule: true,
  calculateTotal: () => 0,
  pickWritable: (d: any) => d,
  toNumber: (v: any) => Number(v) || 0,
  toDateOrNull: () => null,
  toIntOrNull: () => null,
  reloadServiceOrder: jest.fn(async (id: number) => ({ id })),
  emitServiceOrder: jest.fn(),
  appendStatusHistory: () => "[]"
}));
jest.mock("../ContatoDaOsPeloTelefoneService", () => ({
  __esModule: true,
  default: jest.fn()
}));

jest.mock("../../FinancialServices/CreateReceivableFromServiceOrderService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import CreateServiceOrderService from "../CreateServiceOrderService";
import CreateReceivableFromServiceOrderService from "../../FinancialServices/CreateReceivableFromServiceOrderService";
import { reloadServiceOrder } from "../helpers";
import ServiceOrder from "../../../models/ServiceOrder";
import Ticket from "../../../models/Ticket";
import Contact from "../../../models/Contact";
import ContatoDaOsPeloTelefoneService from "../ContatoDaOsPeloTelefoneService";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 1;

const gravado = () => mock(ServiceOrder.create).mock.calls[0][0];

beforeEach(() => {
  jest.clearAllMocks();
  mock(ServiceOrder.findOne).mockResolvedValue(null);
  mock(ServiceOrder.create).mockResolvedValue({ id: 116 });
  mock(ContatoDaOsPeloTelefoneService).mockResolvedValue(null);
});

describe("a O.S. do balcão nasce amarrada ao contato pelo telefone", () => {
  it("nome e telefone digitados, contato existente → contactId preenchido", async () => {
    mock(ContatoDaOsPeloTelefoneService).mockResolvedValue(1515);

    await CreateServiceOrderService({
      companyId: EMPRESA,
      customerName: "carlos daniel",
      customerPhone: "11915656962"
    });

    expect(ContatoDaOsPeloTelefoneService).toHaveBeenCalledWith(
      "11915656962",
      EMPRESA
    );
    expect(gravado().contactId).toBe(1515);
  });

  it("contato inexistente → a O.S. nasce sem vínculo, como antes", async () => {
    await CreateServiceOrderService({
      companyId: EMPRESA,
      customerName: "carlos daniel",
      customerPhone: "11915656962"
    });

    expect(gravado().contactId).toBeNull();
  });

  // Contato escolhido pela pessoa vence: o telefone não é consultado.
  it("com contactId informado, não procura pelo telefone", async () => {
    mock(Contact.findOne).mockResolvedValue({
      id: 9,
      name: "Maria",
      number: "5511900000000"
    });

    await CreateServiceOrderService({
      companyId: EMPRESA,
      contactId: 9,
      customerPhone: "11915656962"
    });

    expect(ContatoDaOsPeloTelefoneService).not.toHaveBeenCalled();
    expect(gravado().contactId).toBe(9);
  });

  it("aberta de um atendimento, herda o contato do ticket sem consultar", async () => {
    mock(Ticket.findOne).mockResolvedValue({
      id: 42,
      contactId: 77,
      contact: { name: "Ana", number: "5511911111111" }
    });

    await CreateServiceOrderService({ companyId: EMPRESA, ticketId: 42 });

    expect(ContatoDaOsPeloTelefoneService).not.toHaveBeenCalled();
    expect(gravado().contactId).toBe(77);
    expect(gravado().ticketId).toBe(42);
  });
});

describe("O.S. que nasce concluída entra no Caixa (2026-11-25)", () => {
  it("chama o lançamento com o status com que a O.S. nasceu", async () => {
    mock(reloadServiceOrder).mockResolvedValueOnce({ id: 116, status: "concluido", totalValue: 280 });

    await CreateServiceOrderService({
      companyId: EMPRESA,
      userId: 276,
      status: "concluido",
      customerName: "Maria"
    } as any);

    expect(CreateReceivableFromServiceOrderService).toHaveBeenCalledWith(
      expect.objectContaining({ companyId: EMPRESA, status: "concluido", userId: 276 })
    );
  });
});
