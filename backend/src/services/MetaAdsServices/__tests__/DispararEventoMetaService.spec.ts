jest.mock("../pixelDaConexao", () => ({ __esModule: true, datasetDaConexao: async () => null, filtrarPixelsDaConexao: (c: any) => c }));
// Ação "Disparar conversão" das automações (14/10/2026). Models e HTTP mockados.
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/TicketReferral", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../../models/MetaConversionConfig", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../../models/MetaConversionLog", () => ({ __esModule: true, default: { count: jest.fn() } }));
jest.mock("../metaConversionsApi", () => ({ __esModule: true, modoDeEnvio: (v: any) => (String(v || "").toLowerCase() === "crm" ? "crm" : "whatsapp"), nomeDoEventoNoModo: (n: string, m: string) => (m === "crm" && n === "LeadSubmitted" ? "CompleteRegistration" : n), enviarEvento: jest.fn(), explicarErro: (e: any) => String(e.message || e) }));
jest.mock("../RegistrarConversaoMetaService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../utils/logger", () => ({ logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import DispararEventoMetaService from "../DispararEventoMetaService";
import Ticket from "../../../models/Ticket";
import TicketReferral from "../../../models/TicketReferral";
import Whatsapp from "../../../models/Whatsapp";
import MetaConversionConfig from "../../../models/MetaConversionConfig";
import MetaConversionLog from "../../../models/MetaConversionLog";
import RegistrarConversaoMetaService from "../RegistrarConversaoMetaService";
import { enviarEvento } from "../metaConversionsApi";

const mock = (fn: any) => fn as jest.Mock;
const cfg = (id: number, name: string) => ({ id, name, datasetId: `DS${id}`, accessToken: `TK${id}`, update: jest.fn() });
const ARGS = { ticketId: 9, companyId: 3, eventName: "LeadSubmitted", automationId: 12 };

describe("DispararEventoMetaService", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mock(Ticket.findOne).mockResolvedValue({ id: 9, whatsappId: 4, value: null });
    mock(TicketReferral.findOne).mockResolvedValue({ ctwaClid: "CLID", createdAt: new Date() });
    mock(Whatsapp.findByPk).mockResolvedValue({ officialWabaId: "WABA" });
    mock(MetaConversionConfig.findAll).mockResolvedValue([cfg(1, "Venda"), cfg(2, "Lead")]);
    mock(MetaConversionLog.count).mockResolvedValue(0);
    mock(enviarEvento).mockResolvedValue({ events_received: 1 });
  });

  it("manda o evento para CADA destino escolhido e registra cada um", async () => {
    const r = await DispararEventoMetaService({ ...ARGS, configIds: [1, 2] });
    expect(r.enviado).toBe(true);
    expect(enviarEvento).toHaveBeenCalledTimes(2);
    expect(enviarEvento).toHaveBeenCalledWith("DS1", "TK1", expect.objectContaining({ eventName: "LeadSubmitted", ctwaClid: "CLID", wabaId: "WABA" }));
    expect(RegistrarConversaoMetaService).toHaveBeenCalledTimes(2);
  });

  it("sem destino escolhido usa só o primeiro ativo", async () => {
    await DispararEventoMetaService(ARGS);
    expect(enviarEvento).toHaveBeenCalledTimes(1);
    expect(enviarEvento).toHaveBeenCalledWith("DS1", "TK1", expect.anything());
  });

  it("o companyId entra na BUSCA dos destinos", async () => {
    await DispararEventoMetaService({ ...ARGS, configIds: [1] });
    const where = mock(MetaConversionConfig.findAll).mock.calls[0][0].where;
    expect(where.companyId).toBe(3);
    expect(where.active).toBe(true);
  });

  it("atendimento sem anúncio (sem ctwa_clid) não manda nada e diz por quê", async () => {
    mock(TicketReferral.findOne).mockResolvedValue(null);
    const r = await DispararEventoMetaService(ARGS);
    expect(r.enviado).toBe(false);
    expect(r.motivo).toMatch(/anúncio/);
    expect(enviarEvento).not.toHaveBeenCalled();
  });

  it("clique com mais de 7 dias fica de fora da janela da Meta", async () => {
    mock(TicketReferral.findOne).mockResolvedValue({ ctwaClid: "CLID", createdAt: new Date(Date.now() - 8 * 86400000) });
    const r = await DispararEventoMetaService(ARGS);
    expect(r.enviado).toBe(false);
    expect(r.motivo).toMatch(/7 dias/);
  });

  it("Purchase sem valor é recusado; com valor do card, vai", async () => {
    const sem = await DispararEventoMetaService({ ...ARGS, eventName: "Purchase" });
    expect(sem.enviado).toBe(false);
    expect(sem.motivo).toMatch(/valor/);

    mock(Ticket.findOne).mockResolvedValue({ id: 9, whatsappId: 4, value: 350 });
    const com = await DispararEventoMetaService({ ...ARGS, eventName: "Purchase" });
    expect(com.enviado).toBe(true);
    expect(enviarEvento).toHaveBeenCalledWith("DS1", "TK1", expect.objectContaining({ value: 350, currency: "BRL" }));
  });

  it("valor da ação vence o do card e aceita vírgula", async () => {
    mock(Ticket.findOne).mockResolvedValue({ id: 9, whatsappId: 4, value: 350 });
    await DispararEventoMetaService({ ...ARGS, eventName: "Purchase", value: "99,5" });
    expect(enviarEvento).toHaveBeenCalledWith("DS1", "TK1", expect.objectContaining({ value: 99.5 }));
  });

  it("o que já saiu para o destino não sai de novo (a Meta não deduplica)", async () => {
    mock(MetaConversionLog.count).mockResolvedValue(1);
    const r = await DispararEventoMetaService(ARGS);
    expect(enviarEvento).not.toHaveBeenCalled();
    expect(r.enviado).toBe(true);
    expect(r.detalhes[0].motivo).toMatch(/já enviado/);
  });

  it("falha em um destino não impede o outro, e vira falha da ação com o motivo", async () => {
    mock(enviarEvento).mockRejectedValueOnce(new Error("token vencido")).mockResolvedValueOnce({});
    const r = await DispararEventoMetaService({ ...ARGS, configIds: [1, 2] });
    expect(r.enviado).toBe(false);
    expect(r.motivo).toMatch(/Venda: token vencido/);
    expect(enviarEvento).toHaveBeenCalledTimes(2);
    const logs = mock(RegistrarConversaoMetaService).mock.calls.map(c => c[0]);
    expect(logs.filter(l => l.erro)).toHaveLength(1);
  });

  it("nome de evento inválido é recusado antes de tocar no banco", async () => {
    const r = await DispararEventoMetaService({ ...ARGS, eventName: "Lead; DROP" });
    expect(r.enviado).toBe(false);
    expect(Ticket.findOne).not.toHaveBeenCalled();
  });

  it("nunca lança", async () => {
    mock(Ticket.findOne).mockRejectedValue(new Error("banco fora"));
    await expect(DispararEventoMetaService(ARGS)).resolves.toMatchObject({ enviado: false });
  });
});
