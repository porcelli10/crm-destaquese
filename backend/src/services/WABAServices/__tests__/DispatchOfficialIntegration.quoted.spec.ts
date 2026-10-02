/*
 * O cliente respondeu CITANDO uma mensagem ("Aqui" em cima da opção de
 * horário). O agente só recebia o wamid da citada e não sabia qual era
 * (Destaque-se, lead 8646-0106, 02/10). O texto vai agora em `quoted`.
 */
const post = jest.fn().mockResolvedValue({});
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

import DispatchOfficialIntegration from "../DispatchOfficialIntegration";

const base = () => ({
  whatsapp: { id: 92, companyId: 54, integrationId: 3 } as any,
  ticket: { id: 1 } as any,
  contact: { name: "@fabi.silva", number: "1633930284929728" } as any,
  message: { id: "m1", body: "oi", fromMe: false },
  channel: "instagram"
});

beforeEach(() => post.mockClear());

describe("DispatchOfficialIntegration — quoted", () => {
  it("manda o texto da mensagem citada ao agente", async () => {
    await DispatchOfficialIntegration({
      ...base(),
      quoted: { body: "segunda, 05/10 às 10:00", fromMe: true }
    });
    expect(post.mock.calls[0][1].quoted).toEqual({
      body: "segunda, 05/10 às 10:00",
      fromMe: true
    });
  });

  it("sem citação, NÃO manda o campo", async () => {
    await DispatchOfficialIntegration({ ...base(), quoted: null });
    expect("quoted" in post.mock.calls[0][1]).toBe(false);
  });
});
