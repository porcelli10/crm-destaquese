/*
 * O template da automação do Kanban chegava ao agente como `fromMe` sem
 * origem, e o agente se pausava achando que um atendente tinha assumido
 * (Infolan 03/10/2026, lead 2205: "Não compareceu" às 10:00, o lead respondeu
 * às 10:53 e ficou sem resposta até um humano entrar às 13:48). A origem da
 * mensagem vai agora em `origin`.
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
import { AUTOR_SISTEMA, camposDoAutor } from "../../../helpers/autorDaMensagem";

const base = () => ({
  whatsapp: { id: 82, companyId: 60, integrationId: 3 } as any,
  ticket: { id: 139865 } as any,
  contact: { name: "Peter", number: "5511949222205" } as any
});

beforeEach(() => post.mockClear());

describe("DispatchOfficialIntegration — origin", () => {
  it("envio do sistema (automação, campanha) leva origin: system", async () => {
    await DispatchOfficialIntegration({
      ...base(),
      message: { id: "w1", body: "Percebemos que você não conseguiu comparecer", fromMe: true, ...camposDoAutor(AUTOR_SISTEMA) }
    });
    expect(post.mock.calls[0][1].origin).toBe("system");
  });

  it("sem autor, NÃO manda o campo (o agente segue tratando como hoje)", async () => {
    await DispatchOfficialIntegration({
      ...base(),
      message: { id: "w2", body: "oi", fromMe: true }
    });
    expect("origin" in post.mock.calls[0][1]).toBe(false);
  });
});
