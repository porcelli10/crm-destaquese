jest.mock("../../AutomationWebhookServices/ListAutomationWebhooksService", () => jest.fn());
jest.mock("axios", () => ({ post: jest.fn() }));

import axios from "axios";
import ListAutomationWebhooksService from "../../AutomationWebhookServices/ListAutomationWebhooksService";
import { gerarResumoPeloAgente, urlDoResumo } from "../agenteResumo";

const lista = ListAutomationWebhooksService as unknown as jest.Mock;
const post = (axios as any).post as jest.Mock;

const EVT = (c: string) => `https://agente.example/api/crm/${c}/evento?secret=s`;

describe("agenteResumo", () => {
  beforeEach(() => jest.clearAllMocks());

  it("prefere o agente da conexão do atendimento (Ritech: Varejo e Atacado)", async () => {
    lista.mockResolvedValue([
      { whatsappId: null, url: EVT("geral") },
      { whatsappId: 33, url: EVT("varejo") },
      { whatsappId: 34, url: EVT("atacado") }
    ]);
    expect(await urlDoResumo(21, 34)).toBe("https://agente.example/api/crm/atacado/resumo?secret=s");
    expect(await urlDoResumo(21, null)).toBe("https://agente.example/api/crm/geral/resumo?secret=s");
  });

  it("webhook que não é do agente não vira endereço", async () => {
    lista.mockResolvedValue([{ whatsappId: null, url: "https://n8n.example/webhook/x" }]);
    expect(await urlDoResumo(1)).toBeNull();
    await expect(gerarResumoPeloAgente({ companyId: 1, pedido: "x" })).rejects.toMatchObject({ statusCode: 400 });
    expect(post).not.toHaveBeenCalled();
  });

  it("manda instruções + pedido e devolve o texto", async () => {
    lista.mockResolvedValue([{ whatsappId: null, url: EVT("c") }]);
    post.mockResolvedValue({ data: { ok: true, texto: "Cliente: Ana", modelo: "gpt-4.1-mini" } });
    const r = await gerarResumoPeloAgente({ companyId: 1, pedido: "<conversa>x</conversa>" });
    expect(r).toEqual({ texto: "Cliente: Ana", modelo: "gpt-4.1-mini" });
    expect(post.mock.calls[0][1].pedido).toBe("<conversa>x</conversa>");
    expect(post.mock.calls[0][1].instrucoes).toContain("<conversa>");
  });

  it("sem crédito na OpenAI vira a frase certa", async () => {
    lista.mockResolvedValue([{ whatsappId: null, url: EVT("c") }]);
    post.mockRejectedValue({ response: { status: 402, data: { erro: "sem crédito" } } });
    await expect(gerarResumoPeloAgente({ companyId: 1, pedido: "x" })).rejects.toMatchObject({
      statusCode: 402
    });
  });
});
