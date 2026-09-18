/*
 * O interruptor "criar a O.S. ao agendar": desligado (ou ausente) não toca em
 * nada; ligado, cria pelo MESMO serviço da ação de coluna — que já recusa a
 * segunda O.S. em andamento. Nunca lança.
 */
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/TicketCustomField", () => ({
  __esModule: true,
  default: { findAll: jest.fn(async () => []) }
}));
jest.mock("../../../services/SettingServices/ListSettingsServiceOne", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../CriarOsPelaAutomacaoService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  __esModule: true,
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() }
}));

import Ticket from "../../../models/Ticket";
import TicketCustomField from "../../../models/TicketCustomField";
import ListSettingsServiceOne from "../../../services/SettingServices/ListSettingsServiceOne";
import CriarOsPelaAutomacaoService from "../CriarOsPelaAutomacaoService";
import CriarOsAoAgendarService from "../CriarOsAoAgendarService";

const mock = (fn: any) => fn as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mock(Ticket.findOne).mockResolvedValue({ id: 42, contactId: 7 });
  mock(CriarOsPelaAutomacaoService).mockResolvedValue({ criada: true, numero: 9 });
});

it("desligado (chave ausente) não consulta o ticket nem cria nada", async () => {
  mock(ListSettingsServiceOne).mockResolvedValue(undefined);

  const r = await CriarOsAoAgendarService({ ticketId: 42, companyId: 1, origem: "campo" });

  expect(r).toBeNull();
  expect(Ticket.findOne).not.toHaveBeenCalled();
  expect(CriarOsPelaAutomacaoService).not.toHaveBeenCalled();
});

it("'disabled' explícito também não cria", async () => {
  mock(ListSettingsServiceOne).mockResolvedValue({ value: "disabled" });
  await CriarOsAoAgendarService({ ticketId: 42, companyId: 1, origem: "coluna" });
  expect(CriarOsPelaAutomacaoService).not.toHaveBeenCalled();
});

it("ligado, cria pelo serviço da automação com a data agendada como previsão", async () => {
  mock(ListSettingsServiceOne).mockResolvedValue({ value: "enabled" });
  const data = new Date(2026, 8, 20, 14, 0);

  const r = await CriarOsAoAgendarService({
    ticketId: 42,
    companyId: 1,
    origem: "campo",
    dataAgendada: data
  });

  expect(r).toEqual({ criada: true, numero: 9 });
  expect(CriarOsPelaAutomacaoService).toHaveBeenCalledWith({
    ticketId: 42,
    contactId: 7,
    companyId: 1,
    status: "aberto",
    automacao: "Agendamento",
    deliveryForecast: data,
    // Completa a O.S. que o movimento do card já abriu, se os campos chegarem depois.
    completarExistente: true
  });
  // O ticket é procurado NA EMPRESA do interruptor.
  expect(Ticket.findOne).toHaveBeenCalledWith(
    expect.objectContaining({ where: { id: 42, companyId: 1 } })
  );
});

it("pela COLUNA, sem data em mãos, lê a 'Data de agendamento' do card — o caso da O.S. 124", async () => {
  mock(ListSettingsServiceOne).mockResolvedValue({ value: "enabled" });
  mock(TicketCustomField.findAll).mockResolvedValue([
    { name: "Resumo da conversa", value: "trocar a tela" },
    { name: "Data de agendamento", value: "segunda, 21/09 à tarde" }
  ]);

  await CriarOsAoAgendarService({ ticketId: 42, companyId: 1, origem: "coluna" });

  const chamada = mock(CriarOsPelaAutomacaoService).mock.calls[0][0];
  expect(chamada.deliveryForecast).toBeInstanceOf(Date);
  expect(chamada.deliveryForecast.getDate()).toBe(21);
  expect(chamada.deliveryForecast.getMonth()).toBe(8);
});

it("a segunda O.S. é recusada pelo serviço de baixo, e isso é devolvido como está", async () => {
  mock(ListSettingsServiceOne).mockResolvedValue({ value: "enabled" });
  mock(CriarOsPelaAutomacaoService).mockResolvedValue({
    criada: false,
    motivo: "o atendimento já tem a O.S. nº 3 em andamento (aberto)"
  });

  const r = await CriarOsAoAgendarService({ ticketId: 42, companyId: 1, origem: "coluna" });

  expect(r?.criada).toBe(false);
});

it("NUNCA lança — roda dentro da gravação do campo e do arrastar do card", async () => {
  mock(ListSettingsServiceOne).mockRejectedValue(new Error("banco fora"));
  await expect(
    CriarOsAoAgendarService({ ticketId: 42, companyId: 1, origem: "campo" })
  ).resolves.toBeNull();
});
