/*
 * O contato do Instagram é gravado pelo `@usuário`, e o nome de exibição do
 * perfil se perdia no caminho até o agente de IA (MM Imports 30/09: o agente
 * não sabia o nome de ninguém que vinha do Direct). Ele vai agora em
 * `contact.profileName`, só quando existe.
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

describe("DispatchOfficialIntegration — profileName", () => {
  it("manda o nome de exibição junto do @ quando existe", async () => {
    await DispatchOfficialIntegration({ ...base(), profileName: "Fabiana Silva" });
    expect(post.mock.calls[0][1].contact).toEqual({
      name: "@fabi.silva",
      number: "1633930284929728",
      profileName: "Fabiana Silva"
    });
  });

  it("sem nome de exibição, o contato sai como sempre saiu", async () => {
    await DispatchOfficialIntegration({ ...base(), profileName: null });
    expect(post.mock.calls[0][1].contact).toEqual({
      name: "@fabi.silva",
      number: "1633930284929728"
    });
  });
});
