/*
 * Pausar/retomar o agente de IA num contato, a pedido da ação do Kanban.
 *
 * Tudo aqui é sobre o FORMATO do que sai, porque o agente ignora em silêncio o
 * que não reconhece: errar o nome do evento, o nome do campo do telefone ou o
 * tipo dele não dá erro em lugar nenhum — dá uma coluna que não pausa, sem uma
 * linha de log dizendo por quê.
 *
 * E o teste da CONEXÃO: a Ritech tem duas conexões e dois agentes; mandar para
 * o errado cala um contato que não é daquele agente e deixa o certo respondendo.
 */
jest.mock("../DispatchAutomationWebhook", () => ({
  __esModule: true,
  // O contrato devolve `{ despachado, bloqueadoPelaColuna? }` desde a trava de
  // coluna — é por `bloqueadoPelaColuna` que a gaveta de execuções distingue
  // "não havia agente configurado" de "a coluna segura o agente".
  default: jest.fn(async () => ({ despachado: true }))
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../AutomationWebhookServices/ListAutomationWebhooksService", () => ({
  __esModule: true,
  webhooksParaAConexao: jest.fn()
}));

import ControlarAgenteDeIaService, {
  EVENTO_POR_ACAO
} from "../ControlarAgenteDeIaService";
import DispatchAutomationWebhook from "../DispatchAutomationWebhook";
import Ticket from "../../../models/Ticket";
import { webhooksParaAConexao } from "../../AutomationWebhookServices/ListAutomationWebhooksService";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 21;

const ticketPadrao = {
  id: 42,
  uuid: "uuid-42",
  whatsappId: 33,
  contact: { id: 7, number: "5511987654321" }
};

/** A régua que o agente usa para achar o telefone dentro do payload. */
const RX_TEL_KEY = /(phone|telefone|numero|celular|whats|msisdn|number|mobile)/i;
const acharTelefone = (obj: any): string | null => {
  for (const [k, v] of Object.entries(obj || {})) {
    if (
      typeof v === "string" &&
      RX_TEL_KEY.test(k) &&
      (v.match(/\d/g) || []).length >= 8
    ) {
      return v;
    }
  }
  return null;
};

beforeEach(() => {
  mock(Ticket.findOne).mockResolvedValue(ticketPadrao);
  mock(webhooksParaAConexao).mockResolvedValue([
    { url: "https://agente.vercel.app/api/crm/ritech-varejo/evento?secret=s1" }
  ]);
});

describe("ControlarAgenteDeIaService", () => {
  /*
   * Pelo canal de EVENTO, o mesmo do botão Aceitar — é ele que aplica a
   * etiqueta "IA Pausada", enfileira a retentativa, registra a auditoria e, na
   * retomada, leva ao bot o que o atendente escreveu.
   */
  it("despacha agent.pause pelo canal de evento, com coluna e telefone", async () => {
    const r = await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar",
      automacao: "Pausar IA",
      coluna: "Pausar IA"
    });

    expect(r.despachado).toBe(true);

    const [companyId, payload, whatsappId] = mock(
      DispatchAutomationWebhook
    ).mock.calls[0];

    expect(companyId).toBe(EMPRESA);
    expect(payload.event).toBe("agent.pause");
    expect(payload.toStep).toBe("Pausar IA");
    expect(payload).toMatchObject({ ticketId: 42, uuid: "uuid-42" });
    expect(whatsappId).toBe(33);
  });

  it("retomar despacha agent.resume", async () => {
    await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "retomar",
      coluna: "Negociação"
    });

    expect(mock(DispatchAutomationWebhook).mock.calls[0][1].event).toBe(
      "agent.resume"
    );
    expect(EVENTO_POR_ACAO).toEqual({
      pausar: "agent.pause",
      retomar: "agent.resume",
      followup: "agent.followup",
      ligar: "agent.call"
    });
  });

  /* Passo "📞 Ligação (IA)" do funil: agent.call com o número PRIMEIRO e os dados da execução depois. */
  it("ligar despacha agent.call com objetivo, execução e passo (número continua o primeiro campo)", async () => {
    mock(Ticket.findOne).mockResolvedValue({ ...ticketPadrao, status: "open" });

    const r = await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "ligar",
      extra: { objetivo: "remarcar", funnelRunId: 7, stepId: 3 }
    });

    expect(r.despachado).toBe(true);
    const payload = mock(DispatchAutomationWebhook).mock.calls[0][1];
    expect(payload.event).toBe("agent.call");
    expect(Object.keys(payload)[1]).toBe("numero");
    expect(payload).toEqual(expect.objectContaining({ objetivo: "remarcar", funnelRunId: 7, stepId: 3 }));
  });

  /*
   * Ligar o follow-up é o vendedor largando o lead que sumiu para o agente
   * cutucar — o atendimento costuma estar ACEITO. A trava do "retomar" não vale.
   */
  it("followup despacha agent.followup mesmo com o atendimento aceito", async () => {
    mock(Ticket.findOne).mockResolvedValue({ ...ticketPadrao, status: "open" });

    const r = await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "followup",
      coluna: "Follow-up"
    });

    expect(r.despachado).toBe(true);
    const payload = mock(DispatchAutomationWebhook).mock.calls[0][1];
    expect(payload.event).toBe("agent.followup");
    expect(payload.toStep).toBe("Follow-up");
  });

  /*
   * Atendimento aceito fica com quem aceitou: a retomada vinda de automação
   * de coluna não acorda o robô por cima da pessoa (IBTECH, ticket 216721).
   */
  it("retomar em atendimento ACEITO não sai — e diz por quê", async () => {
    mock(Ticket.findOne).mockResolvedValue({ ...ticketPadrao, status: "open" });

    const r = await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "retomar",
      coluna: "3 - AGUARDANDO CLIENTE"
    });

    expect(r.despachado).toBe(false);
    expect(r.motivo).toMatch(/aceito pela equipe/);
    expect(DispatchAutomationWebhook).not.toHaveBeenCalled();
  });

  it("pausar em atendimento aceito continua saindo", async () => {
    mock(Ticket.findOne).mockResolvedValue({ ...ticketPadrao, status: "open" });

    const r = await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar"
    });

    expect(r.despachado).toBe(true);
  });

  it("retomar em atendimento na fila (pending) continua saindo", async () => {
    mock(Ticket.findOne).mockResolvedValue({ ...ticketPadrao, status: "pending" });

    const r = await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "retomar"
    });

    expect(r.despachado).toBe(true);
  });

  /*
   * O telefone no payload é o que evita o `GET /ticket?uuid` — o degrau que
   * depende da rede e que já perdeu pausas (incidente de 31/07). Este teste
   * roda a MESMA busca do agente, em vez de só conferir que a chave existe.
   */
  it("o telefone é encontrável pela busca do agente", async () => {
    await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar"
    });

    const payload = mock(DispatchAutomationWebhook).mock.calls[0][1];
    expect(acharTelefone(payload)).toBe("5511987654321");
  });

  /* A busca do agente exige `typeof v === "string"`. */
  it("manda o telefone como STRING", async () => {
    mock(Ticket.findOne).mockResolvedValue({
      ...ticketPadrao,
      contact: { id: 7, number: 5511987654321 as any }
    });

    await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar"
    });

    const payload = mock(DispatchAutomationWebhook).mock.calls[0][1];
    expect(typeof payload.numero).toBe("string");
    expect(acharTelefone(payload)).toBe("5511987654321");
  });

  /* Um SEGUNDO campo casando entregaria o valor errado: a busca fica com o primeiro. */
  it("nenhum outro campo do payload se parece com telefone", async () => {
    await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar",
      coluna: "Pausar IA"
    });

    const payload = mock(DispatchAutomationWebhook).mock.calls[0][1];
    const casam = Object.entries(payload).filter(
      ([k, v]) =>
        typeof v === "string" &&
        RX_TEL_KEY.test(k) &&
        ((v as string).match(/\d/g) || []).length >= 8
    );
    expect(casam.map(([k]) => k)).toEqual(["numero"]);
  });

  it("entrega pela CONEXÃO do atendimento, não pela empresa", async () => {
    await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar"
    });

    expect(webhooksParaAConexao).toHaveBeenCalledWith(EMPRESA, 33);
    expect(mock(DispatchAutomationWebhook).mock.calls[0][2]).toBe(33);
  });

  /*
   * Sem webhook o `DispatchAutomationWebhook` sai calado — e aqui isso viraria
   * "o card se moveu e o robô continua respondendo" sem rastro nenhum.
   */
  it("avisa alto quando não há webhook naquela conexão", async () => {
    mock(webhooksParaAConexao).mockResolvedValue([]);

    const r = await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar"
    });

    expect(r.despachado).toBe(false);
    expect(r.motivo).toMatch(/nenhum agente/i);
    expect(DispatchAutomationWebhook).not.toHaveBeenCalled();
  });

  it("contato sem número não vira evento — o agente cairia no degrau frágil", async () => {
    mock(Ticket.findOne).mockResolvedValue({
      ...ticketPadrao,
      contact: { id: 7, number: null }
    });

    const r = await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar"
    });

    expect(r.despachado).toBe(false);
    expect(r.motivo).toMatch(/número/i);
    expect(DispatchAutomationWebhook).not.toHaveBeenCalled();
  });

  it("o companyId entra na BUSCA do ticket", async () => {
    mock(Ticket.findOne).mockResolvedValue(null);

    const r = await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar"
    });

    expect(r.despachado).toBe(false);
    expect(mock(Ticket.findOne).mock.calls[0][0].where.companyId).toBe(EMPRESA);
    expect(DispatchAutomationWebhook).not.toHaveBeenCalled();
  });

  it("sem coluna, toStep vai nulo (o card pode ter saído do funil)", async () => {
    await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar"
    });

    expect(mock(DispatchAutomationWebhook).mock.calls[0][1].toStep).toBeNull();
    expect(mock(DispatchAutomationWebhook).mock.calls[0][1]).not.toHaveProperty("etiqueta");
  });

  it("ordem vinda da etiqueta de pausa leva o nome dela em `etiqueta`", async () => {
    await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar",
      etiqueta: "IA Desligada"
    });

    expect(mock(DispatchAutomationWebhook).mock.calls[0][1].etiqueta).toBe("IA Desligada");
  });

  /* NUNCA lança: roda no meio da fila de ações da automação. */
  it("não lança quando o banco falha", async () => {
    mock(Ticket.findOne).mockRejectedValue(new Error("banco fora"));

    await expect(
      ControlarAgenteDeIaService({
        ticketId: 42,
        companyId: EMPRESA,
        acao: "pausar"
      })
    ).resolves.toMatchObject({ despachado: false });
  });

  it("não lança quando o disparo falha", async () => {
    mock(DispatchAutomationWebhook).mockRejectedValue(new Error("rede fora"));

    await expect(
      ControlarAgenteDeIaService({
        ticketId: 42,
        companyId: EMPRESA,
        acao: "pausar"
      })
    ).resolves.toMatchObject({ despachado: false });
  });
});
