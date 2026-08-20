import axios from "axios";
import DispatchAutomationWebhook from "../DispatchAutomationWebhook";
import { webhooksParaAConexao } from "../../AutomationWebhookServices/ListAutomationWebhooksService";

jest.mock("axios", () => ({ post: jest.fn() }));
jest.mock("../../AutomationWebhookServices/ListAutomationWebhooksService", () => ({
  __esModule: true,
  default: jest.fn(),
  webhooksParaAConexao: jest.fn()
}));
jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

const post = axios.post as jest.Mock;
const destinos = webhooksParaAConexao as jest.Mock;

const AGENTE_VAREJO = "https://agente.vercel.app/api/crm/ritech-varejo/evento?secret=a";
const AGENTE_ATACADO = "https://agente.vercel.app/api/crm/ritech/evento?secret=a";

const EVENTO = { event: "ticket.accepted", ticketId: 1 };

beforeEach(() => {
  post.mockReset();
  destinos.mockReset();
  post.mockResolvedValue({ status: 200 });
});

describe("DispatchAutomationWebhook", () => {
  it("pergunta pelos destinos DAQUELA conexão", async () => {
    destinos.mockResolvedValue([{ url: AGENTE_VAREJO, whatsappId: 33 }]);

    await DispatchAutomationWebhook(21, EVENTO, 33);

    expect(destinos).toHaveBeenCalledWith(21, 33);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(AGENTE_VAREJO, EVENTO, { timeout: 15000 });
  });

  it("evento sem conexão pergunta sem conexão — só os globais respondem", async () => {
    destinos.mockResolvedValue([]);

    await DispatchAutomationWebhook(21, EVENTO);

    expect(destinos).toHaveBeenCalledWith(21, undefined);
    expect(post).not.toHaveBeenCalled();
  });

  it("manda para TODOS os destinos que a consulta devolveu", async () => {
    destinos.mockResolvedValue([
      { url: AGENTE_VAREJO, whatsappId: 33 },
      { url: "https://n8n.exemplo.com/hook", whatsappId: null }
    ]);

    await DispatchAutomationWebhook(21, EVENTO, 33);

    expect(post.mock.calls.map(c => c[0])).toEqual([
      AGENTE_VAREJO,
      "https://n8n.exemplo.com/hook"
    ]);
  });

  it("um destino que falha NÃO impede os outros, e nada é lançado", async () => {
    destinos.mockResolvedValue([
      { url: AGENTE_VAREJO, whatsappId: 33 },
      { url: AGENTE_ATACADO, whatsappId: null }
    ]);
    post.mockImplementation(async (url: string) => {
      if (url === AGENTE_VAREJO) throw new Error("ECONNRESET");
      return { status: 200 };
    });

    await expect(
      DispatchAutomationWebhook(21, EVENTO, 33)
    ).resolves.toBeUndefined();

    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls.map(c => c[0])).toContain(AGENTE_ATACADO);
  });

  it("dispara em PARALELO: um destino lento não segura o outro", async () => {
    destinos.mockResolvedValue([
      { url: AGENTE_VAREJO, whatsappId: 33 },
      { url: AGENTE_ATACADO, whatsappId: null }
    ]);

    let liberar: () => void = () => undefined;
    const preso = new Promise<void>(resolve => {
      liberar = resolve;
    });

    const chamados: string[] = [];
    post.mockImplementation(async (url: string) => {
      chamados.push(url);
      if (url === AGENTE_VAREJO) await preso;
      return { status: 200 };
    });

    const disparo = DispatchAutomationWebhook(21, EVENTO, 33);

    // `setImmediate` escoa a fila de microtarefas: a consulta e o `map` já
    // rodaram, mas o primeiro POST continua pendurado. Se o disparo fosse em
    // fila, o segundo só sairia depois de o primeiro terminar — e ele não
    // terminou.
    await new Promise(resolve => setImmediate(resolve));
    expect(chamados).toEqual([AGENTE_VAREJO, AGENTE_ATACADO]);

    liberar();
    await disparo;
  });

  it("sem destino nenhum não chama nada", async () => {
    destinos.mockResolvedValue([]);
    await DispatchAutomationWebhook(21, EVENTO, 33);
    expect(post).not.toHaveBeenCalled();
  });

  it("falha ao CONSULTAR os destinos não lança", async () => {
    destinos.mockRejectedValue(new Error("banco fora"));
    await expect(
      DispatchAutomationWebhook(21, EVENTO, 33)
    ).resolves.toBeUndefined();
    expect(post).not.toHaveBeenCalled();
  });
});
