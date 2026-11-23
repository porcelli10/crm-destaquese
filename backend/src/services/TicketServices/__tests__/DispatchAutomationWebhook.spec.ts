import axios from "axios";
import DispatchAutomationWebhook from "../DispatchAutomationWebhook";
import { webhooksParaAConexao } from "../../AutomationWebhookServices/ListAutomationWebhooksService";
import { agenteTravadoPelaColuna } from "../AgenteTravadoPelaColunaService";

jest.mock("axios", () => ({ post: jest.fn() }));
jest.mock("../../AutomationWebhookServices/ListAutomationWebhooksService", () => ({
  __esModule: true,
  default: jest.fn(),
  webhooksParaAConexao: jest.fn()
}));
jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));
/*
 * A LISTA de eventos que retomam o agente vem do módulo de verdade: ela é a
 * régua sob teste, e um Set inventado aqui faria a suíte concordar consigo
 * mesma enquanto o código bloqueasse os eventos errados. Só a ida ao banco é
 * mockada.
 */
jest.mock("../AgenteTravadoPelaColunaService", () => ({
  __esModule: true,
  ...jest.requireActual("../AgenteTravadoPelaColunaService"),
  agenteTravadoPelaColuna: jest.fn(async () => false)
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));
jest.mock("../CardEmColunaDeFechamentoService", () => ({
  __esModule: true,
  casoFechadoDoTicket: jest.fn(async () => null)
}));
// eslint-disable-next-line import/first
import { casoFechadoDoTicket } from "../CardEmColunaDeFechamentoService";

const post = axios.post as jest.Mock;
const casoFechado = casoFechadoDoTicket as jest.Mock;
const destinos = webhooksParaAConexao as jest.Mock;
const travado = agenteTravadoPelaColuna as jest.Mock;

const AGENTE_VAREJO = "https://agente.vercel.app/api/crm/ritech-varejo/evento?secret=a";
const AGENTE_ATACADO = "https://agente.vercel.app/api/crm/ritech/evento?secret=a";

const EVENTO = { event: "ticket.accepted", ticketId: 1 };

beforeEach(() => {
  post.mockReset();
  destinos.mockReset();
  travado.mockReset();
  post.mockResolvedValue({ status: 200 });
  travado.mockResolvedValue(false);
  casoFechado.mockReset();
  casoFechado.mockResolvedValue(null);
});

/*
 * Card em coluna de fechamento quando o agente é solto (Fábio, 2026-11-23):
 * o caso pode ter sido resolvido na bancada, sem conversa no WhatsApp. O agente
 * volta, mas não fala sozinho e trata a próxima mensagem como assunto novo.
 */
describe("DispatchAutomationWebhook — caso fechado", () => {
  beforeEach(() => destinos.mockResolvedValue([{ url: AGENTE_VAREJO, whatsappId: 33 }]));

  it("devolução com o card em Fechado leva casoFechado, a coluna e se o cliente voltou", async () => {
    casoFechado.mockResolvedValue({ coluna: "Fechado", clienteVoltou: false });

    await DispatchAutomationWebhook(85, { event: "ticket.returned", ticketId: 263913 }, 33);

    expect(casoFechado).toHaveBeenCalledWith(85, 263913);
    expect(post.mock.calls[0][1]).toEqual({
      event: "ticket.returned",
      ticketId: 263913,
      casoFechado: true,
      colunaDeFechamento: "Fechado",
      clienteVoltouAposFechar: false
    });
  });

  it("vale também para finalizar e reabrir", async () => {
    casoFechado.mockResolvedValue({ coluna: "Serviço finalizado", clienteVoltou: true });

    await DispatchAutomationWebhook(85, { event: "ticket.closed", ticketId: 1 }, 33);
    await DispatchAutomationWebhook(85, { event: "ticket.reopened", ticketId: 1 }, 33);

    expect(post.mock.calls.map(c => c[1].casoFechado)).toEqual([true, true]);
  });

  it("card fora do fechamento: o evento segue igual", async () => {
    await DispatchAutomationWebhook(85, { event: "ticket.returned", ticketId: 7 }, 33);

    expect(post.mock.calls[0][1]).toEqual({ event: "ticket.returned", ticketId: 7 });
  });

  it("pausar e mensagem não pagam a consulta", async () => {
    await DispatchAutomationWebhook(85, { event: "ticket.accepted", ticketId: 7 }, 33);
    await DispatchAutomationWebhook(85, { event: "message.received", ticketId: 7 }, 33);

    expect(casoFechado).not.toHaveBeenCalled();
  });

  it("erro ao conferir não segura o evento", async () => {
    casoFechado.mockRejectedValue(new Error("banco fora"));

    await DispatchAutomationWebhook(85, { event: "ticket.closed", ticketId: 7 }, 33);

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1]).toEqual({ event: "ticket.closed", ticketId: 7 });
  });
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
    ).resolves.toEqual({ despachado: true });

    // 3 do destino que falha (falha de rede é passageira: tenta de novo, ver
    // `postComNovaTentativa`) + 1 do que deu certo.
    expect(post).toHaveBeenCalledTimes(4);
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
    ).resolves.toEqual({ despachado: false });
    expect(post).not.toHaveBeenCalled();
  });
});

/*
 * A coluna do Kanban marcada com `manterAgentePausado` fecha as três portas
 * que retomam o agente de IA. A guarda mora aqui porque este é o gargalo único
 * de tudo que fala com o agente — o que estes testes protegem é justamente
 * isso: que ela alcance os três eventos e nenhum outro.
 */
describe("DispatchAutomationWebhook — a coluna que mantém o agente pausado", () => {
  beforeEach(() => {
    destinos.mockResolvedValue([{ url: AGENTE_VAREJO, whatsappId: 33 }]);
  });

  it.each(["ticket.returned", "ticket.closed", "agent.resume"])(
    "segura o %s quando o card está numa coluna travada",
    async event => {
      travado.mockResolvedValue(true);

      const r = await DispatchAutomationWebhook(21, { event, ticketId: 7 }, 33);

      expect(travado).toHaveBeenCalledWith(21, 7);
      expect(post).not.toHaveBeenCalled();
      expect(r).toEqual({ despachado: false, bloqueadoPelaColuna: true });
    }
  );

  it.each(["ticket.accepted", "ticket.assigned", "agent.pause"])(
    "deixa o %s passar mesmo com a coluna travada — pausar é o que ela quer",
    async event => {
      travado.mockResolvedValue(true);

      const r = await DispatchAutomationWebhook(21, { event, ticketId: 7 }, 33);

      expect(travado).not.toHaveBeenCalled();
      expect(post).toHaveBeenCalledTimes(1);
      expect(r).toEqual({ despachado: true });
    }
  );

  it("coluna destravada não segura nada", async () => {
    travado.mockResolvedValue(false);

    const r = await DispatchAutomationWebhook(
      21,
      { event: "ticket.closed", ticketId: 7 },
      33
    );

    expect(post).toHaveBeenCalledTimes(1);
    expect(r).toEqual({ despachado: true });
  });

  it("message.received NÃO paga a consulta — é o evento mais frequente do sistema", async () => {
    await DispatchAutomationWebhook(
      21,
      { event: "message.received", ticketId: 7 },
      33
    );

    expect(travado).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("evento de retomada SEM ticketId não consulta e não é segurado", async () => {
    // Sem saber de qual atendimento se trata não há coluna a conferir, e
    // segurar por precaução calaria o agente sem motivo nenhum.
    await DispatchAutomationWebhook(21, { event: "ticket.closed" }, 33);

    expect(travado).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledTimes(1);
  });
});
