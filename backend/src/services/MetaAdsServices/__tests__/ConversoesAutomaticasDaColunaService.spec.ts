// Aviso do painel: o que o sistema já envia à Meta na coluna (07/11/2026).
jest.mock("../../../models/MetaConversionConfig", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../helpers/colunaDoCard", () => ({
  __esModule: true,
  colunaEhDeAgendamento: jest.fn(),
  colunaEhDeFechamento: jest.fn()
}));
jest.mock("../SendTicketLeadConversionService", () => ({ __esModule: true, default: jest.fn(), EVENTO_DE_AGENDAMENTO: "LeadSubmitted" }));
jest.mock("../metaConversionsApi", () => ({
  __esModule: true,
  modoDeEnvio: (v: any) => (String(v || "").toLowerCase() === "crm" ? "crm" : "whatsapp"),
  nomeDoEventoNoModo: (n: string, m: string) => (m === "crm" && n === "LeadSubmitted" ? "CompleteRegistration" : n)
}));

import ConversoesAutomaticasDaColunaService from "../ConversoesAutomaticasDaColunaService";
import MetaConversionConfig from "../../../models/MetaConversionConfig";
import { colunaEhDeAgendamento, colunaEhDeFechamento } from "../../../helpers/colunaDoCard";

const mock = (fn: any) => fn as jest.Mock;

describe("ConversoesAutomaticasDaColunaService", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mock(MetaConversionConfig.findOne).mockResolvedValue({ id: 6, name: "Pixel X", datasetId: "993", sendMode: "crm" });
  });

  it("coluna comum: nada automático e nem consulta o pixel", async () => {
    mock(colunaEhDeAgendamento).mockResolvedValue(false);
    mock(colunaEhDeFechamento).mockResolvedValue(false);
    const r = await ConversoesAutomaticasDaColunaService(10, 1);
    expect(r.conversoes).toEqual([]);
    expect(r.pixel).toBeNull();
    expect(MetaConversionConfig.findOne).not.toHaveBeenCalled();
  });

  it("coluna de agendamento em modo CRM: evento vira CompleteRegistration e LeadSubmitted conta como equivalente", async () => {
    mock(colunaEhDeAgendamento).mockResolvedValue(true);
    mock(colunaEhDeFechamento).mockResolvedValue(false);
    const r = await ConversoesAutomaticasDaColunaService(272, 1);
    expect(r.agendamento).toBe(true);
    expect(r.conversoes).toHaveLength(1);
    expect(r.conversoes[0].evento).toBe("CompleteRegistration");
    expect(r.conversoes[0].equivalentes).toEqual(expect.arrayContaining(["LeadSubmitted", "CompleteRegistration"]));
    expect(r.pixel).toEqual({ id: 6, name: "Pixel X", datasetId: "993", sendMode: "crm" });
    expect(MetaConversionConfig.findOne).toHaveBeenCalledWith({ where: { companyId: 1, active: true } });
  });

  it("coluna de fechamento: Purchase, mesmo sem pixel cadastrado", async () => {
    mock(colunaEhDeAgendamento).mockResolvedValue(false);
    mock(colunaEhDeFechamento).mockResolvedValue(true);
    mock(MetaConversionConfig.findOne).mockResolvedValue(null);
    const r = await ConversoesAutomaticasDaColunaService(227, 1);
    expect(r.fechamento).toBe(true);
    expect(r.conversoes.map(c => c.evento)).toEqual(["Purchase"]);
    expect(r.pixel).toBeNull();
  });

  it("agendamento em modo WhatsApp mantém LeadSubmitted", async () => {
    mock(colunaEhDeAgendamento).mockResolvedValue(true);
    mock(colunaEhDeFechamento).mockResolvedValue(false);
    mock(MetaConversionConfig.findOne).mockResolvedValue({ id: 1, name: null, datasetId: "179", sendMode: "whatsapp" });
    const r = await ConversoesAutomaticasDaColunaService(272, 1);
    expect(r.conversoes[0].evento).toBe("LeadSubmitted");
    expect(r.pixel?.sendMode).toBe("whatsapp");
  });
});
