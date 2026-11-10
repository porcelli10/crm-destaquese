jest.mock("../pixelDaConexao", () => ({ __esModule: true, pixelDaConexao: () => require("../../../models/MetaConversionConfig").default.findOne() }));
// Evento de AGENDAMENTO pra Meta (10/10/2026). Models e HTTP mockados.
jest.mock("../RegistrarConversaoMetaService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/TicketReferral", () => ({ __esModule: true, default: { findOne: jest.fn(), update: jest.fn() } }));
jest.mock("../../../models/TicketCustomField", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../../models/MetaCredential", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/MetaAdAccount", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/MetaConversionConfig", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../helpers/colunaDoCard", () => ({ __esModule: true, cardNaColunaDeAgendamento: jest.fn(), cardNaColunaDeFechamento: jest.fn() }));
jest.mock("../metaConversionsApi", () => ({ __esModule: true, modoDeEnvio: (v: any) => (String(v || "").toLowerCase() === "crm" ? "crm" : "whatsapp"), nomeDoEventoNoModo: (n: string, m: string) => (m === "crm" && n === "LeadSubmitted" ? "CompleteRegistration" : n), obterOuCriarDataset: jest.fn(), enviarEvento: jest.fn(), explicarErro: (e: any) => String(e) }));
jest.mock("../../../utils/logger", () => ({ logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() } }));

import SendTicketLeadConversionService, { EVENTO_DE_AGENDAMENTO } from "../SendTicketLeadConversionService";
import Ticket from "../../../models/Ticket";
import TicketReferral from "../../../models/TicketReferral";
import TicketCustomField from "../../../models/TicketCustomField";
import Whatsapp from "../../../models/Whatsapp";
import Contact from "../../../models/Contact";
import MetaConversionConfig from "../../../models/MetaConversionConfig";
import { cardNaColunaDeAgendamento } from "../../../helpers/colunaDoCard";
import { enviarEvento } from "../metaConversionsApi";

const mock = (fn: any) => fn as jest.Mock;
const ARGS = { ticketId: 500, companyId: 3 };

describe("SendTicketLeadConversionService — agendamento de volta pra Meta", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mock(Ticket.findOne).mockResolvedValue({ id: 500, companyId: 3, whatsappId: 10 });
    mock(TicketReferral.findOne).mockResolvedValue({ id: 77, ctwaClid: "CLID", sourceId: "ad1", leadConversionSentAt: null, createdAt: new Date() });
    mock(TicketReferral.update).mockResolvedValue([1]);
    mock(TicketCustomField.findAll).mockResolvedValue([{ name: "Data de agendamento", value: "12/10/2026 14:00" }]);
    mock(Whatsapp.findByPk).mockResolvedValue({ id: 10, officialWabaId: "WABA", metaDatasetId: null, update: jest.fn() });
    mock(MetaConversionConfig.findOne).mockResolvedValue({ datasetId: "DS", accessToken: "TK", update: jest.fn() });
    mock(enviarEvento).mockResolvedValue({ events_received: 1 });
  });

  it("campo de agendamento preenchido manda LeadSubmitted sem valor", async () => {
    expect(await SendTicketLeadConversionService(ARGS)).toEqual({ enviado: true });
    expect(enviarEvento).toHaveBeenCalledWith("DS", "TK", expect.objectContaining({ eventName: "LeadSubmitted", ctwaClid: "CLID", wabaId: "WABA" }));
    expect(EVENTO_DE_AGENDAMENTO).toBe("LeadSubmitted");
  });

  it("destino em modo CRM: manda com o contato e não exige WABA", async () => {
    mock(Ticket.findOne).mockResolvedValue({ id: 500, companyId: 3, whatsappId: 10, contactId: 9 });
    mock(Whatsapp.findByPk).mockResolvedValue({ id: 10, officialWabaId: null });
    mock(MetaConversionConfig.findOne).mockResolvedValue({ datasetId: "DS", accessToken: "TK", sendMode: "crm", update: jest.fn() });
    mock(Contact.findByPk).mockResolvedValue({ number: "5511999990000", email: "a@b.com", name: "Ana Lima" });
    expect(await SendTicketLeadConversionService(ARGS)).toEqual({ enviado: true });
    expect(enviarEvento).toHaveBeenCalledWith("DS", "TK", expect.objectContaining({
      modo: "crm",
      contato: { phone: "5511999990000", email: "a@b.com", name: "Ana Lima" }
    }));
  });

  it("modo conversa sem WABA continua não enviando", async () => {
    mock(Whatsapp.findByPk).mockResolvedValue({ id: 10, officialWabaId: null });
    expect(((await SendTicketLeadConversionService(ARGS)) as any).motivo).toMatch(/sem WABA/);
    expect(enviarEvento).not.toHaveBeenCalled();
  });

  it("sem campo, vale o card na coluna de agendamento", async () => {
    mock(TicketCustomField.findAll).mockResolvedValue([]);
    mock(cardNaColunaDeAgendamento).mockResolvedValue(true);
    expect(await SendTicketLeadConversionService(ARGS)).toEqual({ enviado: true });
  });

  it("não agendou, não veio de anúncio ou já enviado: não manda", async () => {
    mock(TicketCustomField.findAll).mockResolvedValue([]);
    mock(cardNaColunaDeAgendamento).mockResolvedValue(false);
    expect(await SendTicketLeadConversionService(ARGS)).toEqual({ enviado: false, motivo: "não agendou" });
    mock(TicketReferral.findOne).mockResolvedValue({ id: 77, ctwaClid: null });
    expect(((await SendTicketLeadConversionService(ARGS)) as any).motivo).toMatch(/não veio de anúncio/);
    mock(TicketReferral.findOne).mockResolvedValue({ id: 77, ctwaClid: "CLID", leadConversionSentAt: new Date() });
    expect(((await SendTicketLeadConversionService(ARGS)) as any).motivo).toMatch(/já enviado/);
    expect(enviarEvento).not.toHaveBeenCalled();
  });

  it("clique com mais de 7 dias fica de fora (janela da Meta)", async () => {
    mock(TicketReferral.findOne).mockResolvedValue({ id: 77, ctwaClid: "CLID", leadConversionSentAt: null, createdAt: new Date(Date.now() - 8 * 864e5) });
    expect(((await SendTicketLeadConversionService(ARGS)) as any).motivo).toMatch(/7 dias/);
    expect(enviarEvento).not.toHaveBeenCalled();
  });

  it("falha na Meta libera a trava para tentar de novo", async () => {
    mock(enviarEvento).mockRejectedValue(new Error("recusado"));
    expect(await SendTicketLeadConversionService(ARGS)).toEqual({ enviado: false, motivo: "falha ao falar com a Meta" });
    expect(TicketReferral.update).toHaveBeenLastCalledWith({ leadConversionSentAt: null }, { where: { id: 77 } });
  });
});
