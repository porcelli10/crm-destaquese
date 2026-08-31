/*
 * Pausar/retomar o agente de IA num contato, a pedido de uma automação.
 *
 * O teste que mais importa aqui é o da CONEXÃO: a Ritech tem duas conexões e
 * dois agentes, e mandar a pausa para o endereço errado cala um contato que não
 * é daquele agente e deixa o certo respondendo. Foi esse defeito que fez a
 * tabela `AutomationWebhooks` deixar de ser um campo por empresa.
 */
jest.mock("axios", () => ({
  __esModule: true,
  default: { post: jest.fn() }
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

import axios from "axios";
import ControlarAgenteDeIaService from "../ControlarAgenteDeIaService";
import Ticket from "../../../models/Ticket";
import { webhooksParaAConexao } from "../../AutomationWebhookServices/ListAutomationWebhooksService";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 21;
const EVENTO_VAREJO =
  "https://agente.vercel.app/api/crm/ritech-varejo/evento?secret=s1";
const EVENTO_ATACADO =
  "https://agente.vercel.app/api/crm/ritech-atacado/evento?secret=s2";

const ticketPadrao = {
  id: 42,
  uuid: "uuid-42",
  whatsappId: 33,
  contact: { id: 7, number: "5511987654321" }
};

beforeEach(() => {
  mock(Ticket.findOne).mockResolvedValue(ticketPadrao);
  mock(webhooksParaAConexao).mockResolvedValue([{ url: EVENTO_VAREJO }]);
  mock(axios.post).mockResolvedValue({ data: { ok: true, pausado: true } });
});

describe("ControlarAgenteDeIaService", () => {
  it("chama /pausar do agente com o telefone do contato", async () => {
    const r = await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar",
      automacao: "Pausar IA",
      coluna: "Pausar IA"
    });

    expect(r.enviados).toBe(1);
    const [url, corpo] = mock(axios.post).mock.calls[0];
    expect(url).toBe("https://agente.vercel.app/api/crm/ritech-varejo/pausar?secret=s1");
    expect(corpo).toMatchObject({ numero: "5511987654321", ticketId: 42 });
  });

  it("chama /retomar quando a ação é retomar", async () => {
    await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "retomar"
    });
    expect(mock(axios.post).mock.calls[0][0]).toContain("/retomar?");
  });

  /*
   * A lista sai de `webhooksParaAConexao`, a mesma que os eventos usam. Buscar
   * por empresa mandaria a ordem para os dois agentes da Ritech.
   */
  it("pede os webhooks da CONEXÃO do atendimento, não da empresa", async () => {
    await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar"
    });
    expect(webhooksParaAConexao).toHaveBeenCalledWith(EMPRESA, 33);
  });

  /*
   * Restringida à conexão, a lista ainda pode ter mais de um agente (um da
   * conexão e um global). Pausar em um só deixa o outro respondendo por cima.
   */
  it("alcança TODOS os agentes da lista", async () => {
    mock(webhooksParaAConexao).mockResolvedValue([
      { url: EVENTO_VAREJO },
      { url: EVENTO_ATACADO }
    ]);

    const r = await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar"
    });

    expect(r.enviados).toBe(2);
  });

  it("ignora endereço que não é do agente (n8n, BI)", async () => {
    mock(webhooksParaAConexao).mockResolvedValue([
      { url: "https://n8n.exemplo.com/webhook/abc" },
      { url: EVENTO_VAREJO }
    ]);

    await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar"
    });

    expect(axios.post).toHaveBeenCalledTimes(1);
    expect(mock(axios.post).mock.calls[0][0]).toContain("ritech-varejo");
  });

  /*
   * Sem agente configurado, o card se move e o robô continua respondendo — o
   * pior desfecho para quem montou uma coluna chamada "Pausar IA". O motivo
   * volta para quem chamou, e é ele que vira o WARN no log.
   */
  it("diz o motivo quando não há agente naquela conexão", async () => {
    mock(webhooksParaAConexao).mockResolvedValue([
      { url: "https://n8n.exemplo.com/webhook/abc" }
    ]);

    const r = await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar"
    });

    expect(r.enviados).toBe(0);
    expect(r.motivo).toMatch(/nenhum agente/i);
    expect(axios.post).not.toHaveBeenCalled();
  });

  it("contato sem número não vira chamada — o agente recusaria com 400", async () => {
    mock(Ticket.findOne).mockResolvedValue({
      ...ticketPadrao,
      contact: { id: 7, number: null }
    });

    const r = await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar"
    });

    expect(r.enviados).toBe(0);
    expect(r.motivo).toMatch(/número/i);
    expect(axios.post).not.toHaveBeenCalled();
  });

  it("ticket de outra empresa não existe para este serviço", async () => {
    mock(Ticket.findOne).mockResolvedValue(null);

    const r = await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar"
    });

    expect(r.enviados).toBe(0);
    expect(axios.post).not.toHaveBeenCalled();
    // O companyId entra na BUSCA, nunca numa conferência depois.
    expect(mock(Ticket.findOne).mock.calls[0][0].where.companyId).toBe(EMPRESA);
  });

  /* Cada destino falha sozinho: um agente fora do ar não cala o outro. */
  it("um destino que falha não impede o outro", async () => {
    mock(webhooksParaAConexao).mockResolvedValue([
      { url: EVENTO_VAREJO },
      { url: EVENTO_ATACADO }
    ]);
    mock(axios.post)
      .mockRejectedValueOnce(new Error("502"))
      .mockResolvedValueOnce({ data: { ok: true } });

    const r = await ControlarAgenteDeIaService({
      ticketId: 42,
      companyId: EMPRESA,
      acao: "pausar"
    });

    expect(r.enviados).toBe(1);
  });

  /*
   * NUNCA lança. Roda no meio da fila de ações, entre mandar um template e
   * mover o card.
   */
  it("não lança quando tudo falha", async () => {
    mock(axios.post).mockRejectedValue(new Error("rede fora"));
    await expect(
      ControlarAgenteDeIaService({
        ticketId: 42,
        companyId: EMPRESA,
        acao: "pausar"
      })
    ).resolves.toEqual({ enviados: 0 });
  });

  it("não lança quando o banco falha", async () => {
    mock(Ticket.findOne).mockRejectedValue(new Error("banco fora"));
    await expect(
      ControlarAgenteDeIaService({
        ticketId: 42,
        companyId: EMPRESA,
        acao: "pausar"
      })
    ).resolves.toMatchObject({ enviados: 0 });
  });
});
