jest.mock("../../../libs/socket", () => ({ getIO: jest.fn() }));
const mockFindOne = jest.fn();

jest.mock("../../../models/ServiceOrder", () => ({ __esModule: true, default: { findOne: (...a: any[]) => mockFindOne(...a) } }));
jest.mock("../../../models/ServiceOrderItem", () => ({ __esModule: true, default: { destroy: jest.fn(), bulkCreate: jest.fn() } }));
jest.mock("../../../models/User", () => ({ __esModule: true, default: { findByPk: jest.fn().mockResolvedValue({ name: "Ana" }) } }));
jest.mock("../NotifyServiceOrderStatusService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../tomadorDaOs", () => ({ aplicarTomador: jest.fn(), comoObjeto: (o: any) => o, guardarTomadorNoContato: jest.fn() }));
jest.mock("../ContatoDaOsPeloTelefoneService", () => ({ __esModule: true, default: jest.fn().mockResolvedValue(null) }));
jest.mock("../../StockServices/ConsumeServiceOrderStockService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../FinancialServices/CreateReceivableFromServiceOrderService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../LancarVendaDaOsService", () => ({ __esModule: true, default: jest.fn(), AjustarVendaDaOsService: jest.fn(), STATUS_QUE_VIRA_VENDA: "concluido" }));
jest.mock("../MoverCardDaOsConcluidaService", () => ({ __esModule: true, default: jest.fn(), planejarCardDaOsConcluida: jest.fn().mockResolvedValue(null) }));
jest.mock("../ComissaoDoTecnicoService", () => ({ RegistrarComissaoDoTecnicoService: jest.fn() }));
const mockLembretes = jest.fn();
jest.mock("../lembretesDaOs", () => ({
  ...jest.requireActual("../lembretesDaOs"),
  ShowLembretesService: (...a: any[]) => mockLembretes(...a)
}));
jest.mock("../helpers", () => {
  const real = jest.requireActual("../helpers");
  return { ...real, reloadServiceOrder: jest.fn(async () => ({ id: 1, status: "concluido", totalValue: 100 })), emitServiceOrder: jest.fn() };
});

import UpdateServiceOrderService from "../UpdateServiceOrderService";

const osGravada = (extra: any = {}) => {
  const update = jest.fn();
  mockFindOne.mockResolvedValue({ id: 1, status: "aprovado", closedAt: null, statusHistory: [], items: [], discount: 0, totalValue: 100, update, ...extra });
  return update;
};

describe("UpdateServiceOrderService — data de saída da O.S. entregue", () => {
  beforeEach(() => jest.clearAllMocks());

  it("concluir pelo formulário com a data VAZIA (closedAt: null) carimba agora", async () => {
    const update = osGravada();
    await UpdateServiceOrderService({ id: 1, companyId: 74, status: "concluido", closedAt: null });
    expect(update.mock.calls[0][0].closedAt).toBeInstanceOf(Date);
  });

  it("concluir sem mandar o campo (quadro) continua carimbando", async () => {
    const update = osGravada();
    await UpdateServiceOrderService({ id: 1, companyId: 74, status: "concluido" });
    expect(update.mock.calls[0][0].closedAt).toBeInstanceOf(Date);
  });

  it("data informada no formulário vale como veio", async () => {
    const update = osGravada();
    await UpdateServiceOrderService({ id: 1, companyId: 74, status: "concluido", closedAt: "2026-11-10T15:00:00" });
    expect(update.mock.calls[0][0].closedAt.toISOString()).toBe(new Date("2026-11-10T15:00:00").toISOString());
  });

  it("apagar a data de uma O.S. já concluída mantém a que estava", async () => {
    const antiga = new Date("2026-11-04T19:00:00Z");
    const update = osGravada({ status: "concluido", closedAt: antiga });
    await UpdateServiceOrderService({ id: 1, companyId: 74, closedAt: null });
    expect(update.mock.calls[0][0].closedAt).toBe(antiga);
  });

  it("O.S. em andamento pode ficar sem data", async () => {
    const update = osGravada();
    await UpdateServiceOrderService({ id: 1, companyId: 74, status: "orcamento", closedAt: null });
    expect(update.mock.calls[0][0].closedAt).toBeNull();
  });
});

describe("UpdateServiceOrderService — prazo obrigatório ao aprovar (régua da O.S.)", () => {
  const { LEMBRETES_PADRAO } = jest.requireActual("../lembretesDaOs");
  const comExigencia = (ligado: boolean) =>
    mockLembretes.mockResolvedValue({ ...LEMBRETES_PADRAO, equipe: { ...LEMBRETES_PADRAO.equipe, exigirPrazoAoAprovar: ligado } });

  beforeEach(() => jest.clearAllMocks());

  it("desligado: aprova sem previsão, como sempre", async () => {
    comExigencia(false);
    const update = osGravada({ status: "orcamento", deliveryForecast: null });
    await UpdateServiceOrderService({ id: 1, companyId: 74, status: "aprovado" });
    expect(update).toHaveBeenCalled();
  });

  it("ligado: sem previsão não aprova", async () => {
    comExigencia(true);
    const update = osGravada({ status: "orcamento", deliveryForecast: null });
    await expect(UpdateServiceOrderService({ id: 1, companyId: 74, status: "aprovado" })).rejects.toMatchObject({ statusCode: 400 });
    expect(update).not.toHaveBeenCalled();
  });

  it("ligado: previsão no sábado não aprova; num dia útil aprova", async () => {
    comExigencia(true);
    osGravada({ status: "orcamento" });
    await expect(
      UpdateServiceOrderService({ id: 1, companyId: 74, status: "aprovado", deliveryForecast: "2026-12-05" })
    ).rejects.toMatchObject({ statusCode: 400 });
    const update = osGravada({ status: "orcamento" });
    await UpdateServiceOrderService({ id: 1, companyId: 74, status: "aprovado", deliveryForecast: "2026-12-04" });
    expect(update).toHaveBeenCalled();
  });

  it("ligado: a previsão já gravada vale", async () => {
    comExigencia(true);
    const update = osGravada({ status: "orcamento", deliveryForecast: new Date("2026-12-07T00:00:00Z") });
    await UpdateServiceOrderService({ id: 1, companyId: 74, status: "aprovado" });
    expect(update).toHaveBeenCalled();
  });

  it("troca de status zera a contagem dos lembretes", async () => {
    comExigencia(false);
    const update = osGravada({ status: "orcamento", lembretesEnviados: 2 });
    await UpdateServiceOrderService({ id: 1, companyId: 74, status: "aprovado" });
    expect(update.mock.calls[0][0]).toMatchObject({ lembretesEnviados: 0, ultimoLembreteEm: null });
  });
});

describe("UpdateServiceOrderService — tipo e película", () => {
  beforeEach(() => jest.clearAllMocks());

  it("sem kind no corpo (PUT de status do quadro) não mexe no tipo", async () => {
    const update = osGravada({ kind: "pelicula" });
    await UpdateServiceOrderService({ id: 1, companyId: 74, status: "orcamento" });
    expect(update.mock.calls[0][0]).not.toHaveProperty("kind");
    expect(update.mock.calls[0][0]).not.toHaveProperty("filmApplied");
  });

  it("kind desconhecido vira assistencia; filmApplied em texto vira booleano", async () => {
    const update = osGravada();
    await UpdateServiceOrderService({ id: 1, companyId: 74, kind: "lixo", filmApplied: "true" });
    expect(update.mock.calls[0][0]).toMatchObject({ kind: "assistencia", filmApplied: true });
  });

  it("muda para película e grava o tipo de película", async () => {
    const update = osGravada();
    await UpdateServiceOrderService({ id: 1, companyId: 74, kind: "pelicula", filmType: "Privacidade" });
    expect(update.mock.calls[0][0]).toMatchObject({ kind: "pelicula", filmType: "Privacidade" });
  });
});
