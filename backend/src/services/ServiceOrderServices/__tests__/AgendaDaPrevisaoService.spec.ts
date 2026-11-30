/*
 * O lado IO da previsão na agenda, com o Google, o banco e a config mockados.
 * Nada aqui fala com a rede: interessa QUAL chamada sai, com quais argumentos,
 * e que erro do Google nunca escapa.
 */
jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));

jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

jest.mock("../../../models/ServiceOrder", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), update: jest.fn() }
}));

jest.mock("../../../models/User", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));

jest.mock("../lembretesDaOs", () => ({
  ShowLembretesService: jest.fn(),
  diaDaPrevisao: (p: any) => {
    if (!p) return null;
    const d = new Date(p);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }
}));

jest.mock("../../GoogleCalendarServices/tokenDoGoogle", () => ({
  AgendaParaEscritaService: jest.fn()
}));

jest.mock("../../GoogleCalendarServices/googleCalendarApi", () => ({
  criarEvento: jest.fn(),
  atualizarEvento: jest.fn(),
  apagarEvento: jest.fn(),
  eventoSumiuDaAgenda: jest.fn(() => false)
}));

import * as Sentry from "@sentry/node";
import ServiceOrder from "../../../models/ServiceOrder";
import User from "../../../models/User";
import { logger } from "../../../utils/logger";
import { ShowLembretesService } from "../lembretesDaOs";
import { AgendaParaEscritaService } from "../../GoogleCalendarServices/tokenDoGoogle";
import {
  apagarEvento,
  atualizarEvento,
  criarEvento,
  eventoSumiuDaAgenda
} from "../../GoogleCalendarServices/googleCalendarApi";
import agendarAgendaDaPrevisao, {
  SincronizarAgendaDaPrevisaoService
} from "../AgendaDaPrevisaoService";

const mock = (fn: any) => fn as jest.Mock;
const EMPRESA = 10;

const linha = (extra: Record<string, any> = {}) => ({
  id: 42,
  number: 1083,
  status: "aprovado",
  deliveryForecast: new Date("2026-12-05T00:00:00Z"),
  agendaEventoId: null,
  customerName: "Raphael Negri",
  equipmentType: "Câmera",
  brand: "Canon",
  model: "EOS R6",
  technicianId: 3,
  ...extra
});

const ligar = (on = true) =>
  mock(ShowLembretesService).mockResolvedValue({ equipe: { agendaDaPrevisao: on } });

beforeEach(() => {
  ligar(true);
  mock(AgendaParaEscritaService).mockResolvedValue({ ok: true, accessToken: "at", calendarId: "cal@group", fuso: "America/Sao_Paulo" });
  mock(User.findByPk).mockResolvedValue({ name: "Bruno" });
  mock(criarEvento).mockResolvedValue({ id: "novo-ev" });
  mock(atualizarEvento).mockResolvedValue({ id: "ev1" });
  mock(apagarEvento).mockResolvedValue(undefined);
  mock(eventoSumiuDaAgenda).mockReturnValue(false);
  process.env.FRONTEND_URL = "https://atende.exemplo.com/";
});

describe("SincronizarAgendaDaPrevisaoService", () => {
  it("cria o evento de dia inteiro e grava o id na O.S.", async () => {
    mock(ServiceOrder.findOne).mockResolvedValue(linha());

    await SincronizarAgendaDaPrevisaoService({ companyId: EMPRESA, serviceOrderId: 42 });

    expect(criarEvento).toHaveBeenCalledTimes(1);
    const [token, agenda, evento] = mock(criarEvento).mock.calls[0];
    expect(token).toBe("at");
    expect(agenda).toBe("cal@group");
    expect(evento.summary).toBe("Entrega O.S. 1083 · Canon EOS R6");
    expect(evento.start).toEqual({ dateTime: "2026-12-05T09:00:00", timeZone: "America/Sao_Paulo" });
    expect(evento.end).toEqual({ dateTime: "2026-12-05T10:00:00", timeZone: "America/Sao_Paulo" });
    expect(evento.description).toContain("Técnico: Bruno");
    expect(evento.description).toContain("https://atende.exemplo.com/service-orders?os=42");
    expect(ServiceOrder.update).toHaveBeenCalledWith(
      { agendaEventoId: "novo-ev" },
      { where: { id: 42, companyId: EMPRESA } }
    );
  });

  it("desligado na empresa: não fala com o Google", async () => {
    ligar(false);
    mock(ServiceOrder.findOne).mockResolvedValue(linha());

    await SincronizarAgendaDaPrevisaoService({ companyId: EMPRESA, serviceOrderId: 42 });

    expect(AgendaParaEscritaService).not.toHaveBeenCalled();
    expect(criarEvento).not.toHaveBeenCalled();
  });

  it("sem agenda conectada: não faz nada e registra só uma vez", async () => {
    mock(AgendaParaEscritaService).mockResolvedValue({ ok: false, motivo: "agenda do Google não conectada" });
    mock(ServiceOrder.findOne).mockResolvedValue(linha());

    await SincronizarAgendaDaPrevisaoService({ companyId: 77, serviceOrderId: 42 });
    await SincronizarAgendaDaPrevisaoService({ companyId: 77, serviceOrderId: 42 });

    expect(criarEvento).not.toHaveBeenCalled();
    const avisos = mock(logger.info).mock.calls.filter(c => String(c[0]).includes("empresa 77"));
    expect(avisos).toHaveLength(1);
  });

  it("data nova: atualiza o evento existente", async () => {
    const antes = linha({ agendaEventoId: "ev1" });
    mock(ServiceOrder.findOne).mockResolvedValue(
      linha({ agendaEventoId: "ev1", deliveryForecast: new Date("2026-12-09T00:00:00Z") })
    );

    await SincronizarAgendaDaPrevisaoService({ companyId: EMPRESA, serviceOrderId: 42, antes });

    expect(atualizarEvento).toHaveBeenCalledWith(
      "at",
      "cal@group",
      "ev1",
      expect.objectContaining({
        start: { dateTime: "2026-12-09T09:00:00", timeZone: "America/Sao_Paulo" },
        end: { dateTime: "2026-12-09T10:00:00", timeZone: "America/Sao_Paulo" }
      })
    );
    expect(criarEvento).not.toHaveBeenCalled();
  });

  it("evento apagado à mão na agenda: cria outro e grava o id novo", async () => {
    mock(ServiceOrder.findOne).mockResolvedValue(linha({ agendaEventoId: "ev1" }));
    mock(atualizarEvento).mockRejectedValue(new Error("410"));
    mock(eventoSumiuDaAgenda).mockReturnValue(true);

    await SincronizarAgendaDaPrevisaoService({ companyId: EMPRESA, serviceOrderId: 42 });

    expect(criarEvento).toHaveBeenCalledTimes(1);
    expect(ServiceOrder.update).toHaveBeenCalledWith({ agendaEventoId: "novo-ev" }, expect.anything());
  });

  it("O.S. concluída: apaga o evento e limpa o id", async () => {
    mock(ServiceOrder.findOne).mockResolvedValue(linha({ status: "concluido", agendaEventoId: "ev1" }));

    await SincronizarAgendaDaPrevisaoService({ companyId: EMPRESA, serviceOrderId: 42 });

    expect(apagarEvento).toHaveBeenCalledWith("at", "cal@group", "ev1");
    expect(ServiceOrder.update).toHaveBeenCalledWith({ agendaEventoId: null }, expect.anything());
  });

  it("O.S. excluída: apaga pelo retrato, sem reler nem gravar no banco", async () => {
    await SincronizarAgendaDaPrevisaoService({
      companyId: EMPRESA,
      serviceOrderId: 42,
      excluida: linha({ agendaEventoId: "ev1" }) as any
    });

    expect(ServiceOrder.findOne).not.toHaveBeenCalled();
    expect(apagarEvento).toHaveBeenCalledWith("at", "cal@group", "ev1");
    expect(ServiceOrder.update).not.toHaveBeenCalled();
  });
});

describe("agendarAgendaDaPrevisao", () => {
  it("erro do Google nunca escapa: vira log + Sentry", async () => {
    mock(ServiceOrder.findOne).mockResolvedValue(linha());
    mock(criarEvento).mockRejectedValue(new Error("Google fora do ar"));

    await expect(agendarAgendaDaPrevisao({ companyId: EMPRESA, serviceOrderId: 42 })).resolves.toBeUndefined();

    expect(Sentry.captureException).toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
    expect(ServiceOrder.update).not.toHaveBeenCalled();
  });

  it("duas edições seguidas da mesma O.S. rodam em fila (não criam dois eventos)", async () => {
    // A 1ª leitura vê sem evento e cria; a 2ª (depois da 1ª terminar) já vê o id.
    mock(ServiceOrder.findOne)
      .mockResolvedValueOnce(linha())
      .mockResolvedValueOnce(linha({ agendaEventoId: "novo-ev" }));

    const a = agendarAgendaDaPrevisao({ companyId: EMPRESA, serviceOrderId: 42 });
    const b = agendarAgendaDaPrevisao({ companyId: EMPRESA, serviceOrderId: 42, antes: linha({ agendaEventoId: "novo-ev" }) as any });
    await Promise.all([a, b]);

    expect(criarEvento).toHaveBeenCalledTimes(1);
    expect(atualizarEvento).not.toHaveBeenCalled();
  });
});
