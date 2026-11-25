jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn(), destroy: jest.fn() }
}));
jest.mock("../../../models/ServiceOrder", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Company", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../../models/User", () => ({ __esModule: true, default: {} }));
jest.mock("../../../helpers/empresaPausada", () => ({
  empresaEstaPausada: jest.fn()
}));
jest.mock("../ServiceOrderLogoService", () => ({
  ShowServiceOrderLogoService: jest.fn(),
  ShowServiceOrderColorService: jest.fn()
}));
jest.mock("../PublicServiceOrderService", () => ({
  gerarToken: () => "b".repeat(32)
}));

import Setting from "../../../models/Setting";
import ServiceOrder from "../../../models/ServiceOrder";
import Company from "../../../models/Company";
import { empresaEstaPausada } from "../../../helpers/empresaPausada";
import {
  ShowServiceOrderColorService,
  ShowServiceOrderLogoService
} from "../ServiceOrderLogoService";
import {
  GerarTokenDaTvService,
  PainelTvPorTokenService,
  SERVICE_ORDER_TV_TOKEN_KEY
} from "../PainelTvDaOsService";

const mock = (fn: any) => fn as jest.Mock;
const TOKEN = "a".repeat(32);
const AGORA = Date.parse("2026-11-25T15:00:00Z");

beforeEach(() => {
  jest.clearAllMocks();
  mock(Setting.findOne).mockResolvedValue({ companyId: 9, value: TOKEN });
  mock(empresaEstaPausada).mockResolvedValue(false);
  mock(Company.findByPk).mockResolvedValue({ name: "IBTECH" });
  mock(ShowServiceOrderLogoService).mockResolvedValue({ fileName: null });
  mock(ShowServiceOrderColorService).mockResolvedValue("#682EE3");
  mock(ServiceOrder.findAll).mockResolvedValue([
    {
      id: 1,
      number: 10,
      status: "aprovado",
      equipmentType: "Celular",
      brand: "Apple",
      model: "iPhone 11",
      deliveryForecast: new Date("2026-11-20T00:00:00Z"),
      urgent: false,
      needsPart: true,
      partDescription: "Tela",
      technician: { name: "Matheus Andrade" },
      customerName: "Fulano de Tal",
      customerPhone: "5592999999999",
      devicePassword: "1234",
      internalNotes: "cobrar à vista",
      totalValue: 500
    }
  ]);
});

describe("PainelTvPorTokenService", () => {
  it("token fora do formato é 404 sem consultar o banco", async () => {
    await expect(PainelTvPorTokenService("abc", AGORA)).rejects.toMatchObject({
      statusCode: 404
    });
    expect(Setting.findOne).not.toHaveBeenCalled();
  });

  it("token que não é de ninguém é o mesmo 404", async () => {
    mock(Setting.findOne).mockResolvedValue(null);
    await expect(PainelTvPorTokenService(TOKEN, AGORA)).rejects.toMatchObject({
      statusCode: 404
    });
    expect(Setting.findOne).toHaveBeenCalledWith({
      where: { key: SERVICE_ORDER_TV_TOKEN_KEY, value: TOKEN }
    });
  });

  it("empresa pausada perde a TV", async () => {
    mock(empresaEstaPausada).mockResolvedValue(true);
    await expect(PainelTvPorTokenService(TOKEN, AGORA)).rejects.toMatchObject({
      statusCode: 403,
      message: "ERR_TV_PAUSED"
    });
  });

  it("só lê as O.S. da empresa do token, em andamento", async () => {
    await PainelTvPorTokenService(TOKEN, AGORA);
    const args = mock(ServiceOrder.findAll).mock.calls[0][0];
    expect(args.where.companyId).toBe(9);
    expect(Object.getOwnPropertySymbols(args.where.status).length).toBe(1);
  });

  it("não deixa sair dado de cliente, valor, senha nem observação", async () => {
    const painel = await PainelTvPorTokenService(TOKEN, AGORA);
    const os = painel.ordens[0];

    expect(os).toEqual({
      id: 1,
      numero: 10,
      status: "aprovado",
      situacao: "Aprovado",
      equipamento: "Celular · Apple · iPhone 11",
      prazo: "2026-11-20",
      diasParaPrazo: -5,
      marcas: ["vencido", "aguardando_peca"],
      peca: "Tela",
      tecnico: "Matheus",
      entradaEm: undefined
    });
    const texto = JSON.stringify(painel);
    ["Fulano", "5592999999999", "1234", "cobrar", "500"].forEach(v =>
      expect(texto).not.toContain(v)
    );
    expect(painel.resumo).toMatchObject({ total: 1, vencido: 1, aguardando_peca: 1 });
  });
});

describe("GerarTokenDaTvService", () => {
  it("troca o token existente em vez de criar outro", async () => {
    const update = jest.fn();
    mock(Setting.findOne).mockResolvedValue({ update });
    const token = await GerarTokenDaTvService(9);
    expect(token).toBe("b".repeat(32));
    expect(update).toHaveBeenCalledWith({ value: token });
    expect(Setting.create).not.toHaveBeenCalled();
  });
});
