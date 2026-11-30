/*
 * Etiqueta/coluna que mantém o agente pausado ("IA Desligada") vai em TODA
 * mensagem do cliente encaminhada ao agente (2026-11-30): a trava não pode
 * depender só do agent.pause de quando a etiqueta entrou.
 */
const post = jest.fn().mockResolvedValue({});
const trava = jest.fn();
jest.mock("axios", () => ({ __esModule: true, default: { post: (...a: any[]) => post(...a) } }));
jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));
jest.mock("../../../models/QueueIntegrations", () => ({
  __esModule: true,
  default: {
    findByPk: jest.fn().mockResolvedValue({ type: "webhook", urlN8N: "https://agente/webhook" })
  }
}));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: {} }));
jest.mock("../../TicketServices/AgenteTravadoPelaColunaService", () => ({
  etiquetaQueTravaOAgente: (...a: any[]) => trava(...a)
}));

import DispatchOfficialIntegration from "../DispatchOfficialIntegration";

const base = () => ({
  whatsapp: { id: 82, companyId: 60, integrationId: 3 } as any,
  ticket: { id: 139865 } as any,
  contact: { name: "Peter", number: "5511949222205" } as any
});

beforeEach(() => {
  post.mockClear();
  trava.mockReset();
});

describe("DispatchOfficialIntegration — agenteTravado", () => {
  it("mensagem do cliente em atendimento com IA Desligada leva o nome da etiqueta", async () => {
    trava.mockResolvedValue("IA Desligada");
    await DispatchOfficialIntegration({ ...base(), message: { id: "w1", body: "oi", fromMe: false } });
    expect(trava).toHaveBeenCalledWith(60, 139865);
    expect(post.mock.calls[0][1].agenteTravado).toBe("IA Desligada");
  });

  it("sem trava, o campo não vai", async () => {
    trava.mockResolvedValue(null);
    await DispatchOfficialIntegration({ ...base(), message: { id: "w2", body: "oi", fromMe: false } });
    expect("agenteTravado" in post.mock.calls[0][1]).toBe(false);
  });

  it("mensagem da loja (fromMe) nem consulta", async () => {
    await DispatchOfficialIntegration({ ...base(), message: { id: "w3", body: "oi", fromMe: true } });
    expect(trava).not.toHaveBeenCalled();
    expect("agenteTravado" in post.mock.calls[0][1]).toBe(false);
  });
});
