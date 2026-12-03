jest.mock("../../../libs/socket", () => ({ getIO: jest.fn() }));
const mockOsFindOne = jest.fn();
const mockOsCount = jest.fn();
const mockOsUpdate = jest.fn();
jest.mock("../../../models/ServiceOrder", () => ({
  __esModule: true,
  default: {
    findOne: (...a: any[]) => mockOsFindOne(...a),
    count: (...a: any[]) => mockOsCount(...a),
    update: (...a: any[]) => mockOsUpdate(...a)
  }
}));
const mockSit = { findOne: jest.fn(), findAll: jest.fn(), count: jest.fn(), max: jest.fn(), create: jest.fn() };
jest.mock("../../../models/ServiceOrderSituation", () => ({ __esModule: true, default: mockSit }));
jest.mock("../../../models/ServiceOrderItem", () => ({ __esModule: true, default: { destroy: jest.fn(), bulkCreate: jest.fn() } }));
jest.mock("../../../models/User", () => ({ __esModule: true, default: { findByPk: jest.fn().mockResolvedValue({ name: "Ana" }) } }));
const mockNotify = jest.fn();
jest.mock("../NotifyServiceOrderStatusService", () => ({ __esModule: true, default: (...a: any[]) => mockNotify(...a) }));
jest.mock("../tomadorDaOs", () => ({ aplicarTomador: jest.fn(), comoObjeto: (o: any) => o, guardarTomadorNoContato: jest.fn() }));
jest.mock("../ContatoDaOsPeloTelefoneService", () => ({ __esModule: true, default: jest.fn().mockResolvedValue(null) }));
jest.mock("../../StockServices/ConsumeServiceOrderStockService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../FinancialServices/CreateReceivableFromServiceOrderService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../LancarVendaDaOsService", () => ({ __esModule: true, default: jest.fn(), AjustarVendaDaOsService: jest.fn(), STATUS_QUE_VIRA_VENDA: "concluido" }));
jest.mock("../MoverCardDaOsConcluidaService", () => ({ __esModule: true, default: jest.fn(), planejarCardDaOsConcluida: jest.fn().mockResolvedValue(null) }));
jest.mock("../ComissaoDoTecnicoService", () => ({ RegistrarComissaoDoTecnicoService: jest.fn() }));
jest.mock("../AgendaDaPrevisaoService", () => ({ __esModule: true, default: jest.fn(), retratoDaOs: () => ({}) }));
jest.mock("../lembretesDaOs", () => {
  const real = jest.requireActual("../lembretesDaOs");
  return { ...real, ShowLembretesService: jest.fn(async () => real.LEMBRETES_PADRAO) };
});
jest.mock("../helpers", () => {
  const real = jest.requireActual("../helpers");
  return { ...real, reloadServiceOrder: jest.fn(async () => ({ id: 1, status: "aprovado", totalValue: 100 })), emitServiceOrder: jest.fn() };
});

import { Op } from "sequelize";
import UpdateServiceOrderService from "../UpdateServiceOrderService";
import { atualizarSituacao, criarSituacao, resolverSituacao } from "../situacoesDaOs";
import { buildServiceOrderWhere } from "../serviceOrderFilters";
import { rotuloDaOs } from "../serviceOrderStatus";

const osGravada = (extra: any = {}) => {
  const update = jest.fn();
  mockOsFindOne.mockResolvedValue({ id: 1, status: "aprovado", situationId: null, closedAt: null, statusHistory: null, items: [], discount: 0, totalValue: 100, update, ...extra });
  return update;
};

describe("situações de O.S. da empresa", () => {
  beforeEach(() => jest.clearAllMocks());

  it("resolver: undefined não mexe, vazio volta à etapa fixa, id vira a etapa equivalente", async () => {
    expect(await resolverSituacao(9, undefined)).toBeUndefined();
    expect(await resolverSituacao(9, null)).toEqual({ situationId: null });
    mockSit.findOne.mockResolvedValue({ id: 3, baseStatus: "aprovado", name: "Aguardando peça" });
    expect(await resolverSituacao(9, "3")).toEqual({ situationId: 3, status: "aprovado", nome: "Aguardando peça" });
    expect(mockSit.findOne.mock.calls[0][0].where).toEqual({ id: 3, companyId: 9 });
  });

  it("situação de outra empresa não é aceita", async () => {
    mockSit.findOne.mockResolvedValue(null);
    await expect(resolverSituacao(9, 4)).rejects.toMatchObject({ statusCode: 404 });
  });

  it("criar exige nome, etapa válida e nome sem repetir", async () => {
    mockSit.count.mockResolvedValue(0);
    mockSit.findAll.mockResolvedValue([{ id: 1, name: "Na bancada" }]);
    await expect(criarSituacao(9, { name: " ", baseStatus: "aprovado" })).rejects.toBeTruthy();
    await expect(criarSituacao(9, { name: "X", baseStatus: "inventado" })).rejects.toBeTruthy();
    await expect(criarSituacao(9, { name: "na  BANCADA", baseStatus: "aprovado" })).rejects.toBeTruthy();
    mockSit.max.mockResolvedValue(2);
    mockSit.create.mockResolvedValue({ id: 5 });
    await criarSituacao(9, { name: "Aguardando peça", baseStatus: "aprovado", color: "lixo" });
    expect(mockSit.create.mock.calls[0][0]).toMatchObject({ companyId: 9, name: "Aguardando peça", baseStatus: "aprovado", color: "#6B7280", position: 3 });
  });

  it("não troca a etapa equivalente de situação em uso", async () => {
    const update = jest.fn();
    mockSit.findOne.mockResolvedValue({ id: 3, name: "Aguardando peça", baseStatus: "aprovado", color: "#111111", update });
    mockSit.findAll.mockResolvedValue([]);
    mockOsCount.mockResolvedValue(4);
    await expect(atualizarSituacao(9, 3, { baseStatus: "orcamento" })).rejects.toMatchObject({ statusCode: 400 });
    expect(update).not.toHaveBeenCalled();
  });

  it("filtro: s:<id> filtra pela situação; etapa + situação juntas viram OU", () => {
    const so = buildServiceOrderWhere({ companyId: 9, status: "s:3" }) as any;
    expect(so.situationId).toEqual({ [Op.in]: [3] });
    const junto = buildServiceOrderWhere({ companyId: 9, status: "aberto,s:3" }) as any;
    expect(junto.status).toBeUndefined();
    expect(JSON.stringify(junto[Op.and])).toBeDefined();
    expect(junto[Op.and][0][Op.or]).toEqual([{ status: { [Op.in]: ["aberto"] } }, { situationId: { [Op.in]: [3] } }]);
  });

  it("rótulo: a situação vence a etapa", () => {
    expect(rotuloDaOs({ status: "aprovado", situation: { name: "Na bancada" } })).toBe("Na bancada");
    expect(rotuloDaOs({ status: "aprovado", situation: null })).toBe("Aprovado");
  });
});

describe("UpdateServiceOrderService com situação", () => {
  beforeEach(() => jest.clearAllMocks());

  it("escolher situação da mesma etapa: grava, registra no histórico e NÃO avisa o cliente", async () => {
    const update = osGravada();
    mockSit.findOne.mockResolvedValue({ id: 3, baseStatus: "aprovado", name: "Na bancada" });
    await UpdateServiceOrderService({ id: 1, companyId: 9, situationId: 3 });
    const gravado = update.mock.calls[0][0];
    expect(gravado.situationId).toBe(3);
    expect(gravado.status).toBe("aprovado");
    expect(JSON.parse(gravado.statusHistory)[0]).toMatchObject({ status: "aprovado", situacao: "Na bancada" });
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("situação de outra etapa muda o status e segue o fluxo (avisa)", async () => {
    const update = osGravada({ status: "orcamento" });
    mockSit.findOne.mockResolvedValue({ id: 3, baseStatus: "aprovado", name: "Na bancada" });
    await UpdateServiceOrderService({ id: 1, companyId: 9, situationId: 3 });
    expect(update.mock.calls[0][0].status).toBe("aprovado");
    expect(mockNotify).toHaveBeenCalled();
  });

  it("mudar só a etapa fixa tira a situação", async () => {
    const update = osGravada({ situationId: 3 });
    await UpdateServiceOrderService({ id: 1, companyId: 9, status: "concluido" });
    expect(update.mock.calls[0][0].situationId).toBeNull();
  });

  it("salvar o modal sem mexer na etapa não apaga a situação", async () => {
    const update = osGravada({ situationId: 3 });
    await UpdateServiceOrderService({ id: 1, companyId: 9, status: "aprovado", customerName: "Ana" });
    expect(update.mock.calls[0][0].situationId).toBeUndefined();
  });
});
