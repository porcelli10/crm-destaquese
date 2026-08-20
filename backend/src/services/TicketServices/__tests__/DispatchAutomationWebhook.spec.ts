import axios from "axios";
import DispatchAutomationWebhook from "../DispatchAutomationWebhook";
import ListSettingsServiceOne from "../../SettingServices/ListSettingsServiceOne";

jest.mock("axios", () => ({ post: jest.fn() }));
jest.mock("../../SettingServices/ListSettingsServiceOne", () => jest.fn());
jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

const post = axios.post as jest.Mock;
const setting = ListSettingsServiceOne as unknown as jest.Mock;

const AGENTE = "https://agente.vercel.app/api/crm/x/evento?secret=abc";
const N8N = "https://n8n.exemplo.com/webhook/abc";

const configurado = (valor: string) => setting.mockResolvedValue({ value: valor });

const EVENTO = { event: "ticket.accepted", ticketId: 1 };

beforeEach(() => {
  post.mockReset();
  setting.mockReset();
  post.mockResolvedValue({ status: 200 });
});

describe("DispatchAutomationWebhook", () => {
  it("manda para o único endereço configurado", async () => {
    configurado(AGENTE);

    await DispatchAutomationWebhook(7, EVENTO);

    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(AGENTE, EVENTO, { timeout: 15000 });
  });

  it("manda para TODOS os endereços da lista", async () => {
    configurado(`${AGENTE}\n${N8N}`);

    await DispatchAutomationWebhook(7, EVENTO);

    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls.map(c => c[0])).toEqual([AGENTE, N8N]);
  });

  it("um destino que falha NÃO impede os outros, e nada é lançado", async () => {
    configurado(`${AGENTE}\n${N8N}`);
    post.mockImplementation(async (url: string) => {
      if (url === AGENTE) throw new Error("ECONNRESET");
      return { status: 200 };
    });

    await expect(DispatchAutomationWebhook(7, EVENTO)).resolves.toBeUndefined();

    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls.map(c => c[0])).toContain(N8N);
  });

  it("dispara em PARALELO: um destino lento não segura o outro", async () => {
    configurado(`${AGENTE}\n${N8N}`);

    let liberar: () => void = () => undefined;
    const preso = new Promise<void>(resolve => {
      liberar = resolve;
    });

    const chamados: string[] = [];
    post.mockImplementation(async (url: string) => {
      chamados.push(url);
      if (url === AGENTE) await preso;
      return { status: 200 };
    });

    const disparo = DispatchAutomationWebhook(7, EVENTO);

    // `setImmediate` escoa a fila de microtarefas: a leitura do Setting e o
    // `map` já rodaram, mas o primeiro POST continua pendurado. Se o disparo
    // fosse em fila, o segundo só sairia depois de o primeiro terminar — e ele
    // não terminou.
    await new Promise(resolve => setImmediate(resolve));
    expect(chamados).toEqual([AGENTE, N8N]);

    liberar();
    await disparo;
  });

  it("não chama nada quando não há endereço configurado", async () => {
    setting.mockResolvedValue(undefined);
    await DispatchAutomationWebhook(7, EVENTO);
    expect(post).not.toHaveBeenCalled();

    configurado("   ");
    await DispatchAutomationWebhook(7, EVENTO);
    expect(post).not.toHaveBeenCalled();
  });

  it("valor que não é URL não vira requisição", async () => {
    configurado("agente.vercel.app/api/crm/x/evento");
    await DispatchAutomationWebhook(7, EVENTO);
    expect(post).not.toHaveBeenCalled();
  });

  it("não repete o mesmo endereço escrito duas vezes", async () => {
    configurado(`${AGENTE}\n${AGENTE}`);
    await DispatchAutomationWebhook(7, EVENTO);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("falha ao LER a configuração não lança", async () => {
    setting.mockRejectedValue(new Error("banco fora"));
    await expect(DispatchAutomationWebhook(7, EVENTO)).resolves.toBeUndefined();
    expect(post).not.toHaveBeenCalled();
  });
});
