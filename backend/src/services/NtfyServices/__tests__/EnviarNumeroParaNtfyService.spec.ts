/*
 * O envio do número para o celular.
 *
 * Os testes que justificam o arquivo:
 *
 * 1. **A empresa entra na BUSCA do ticket.** Sem isso, um id solto mandaria o
 *    telefone do cliente de outra empresa do CRM para o celular desta.
 * 2. **O número passa pela régua antes de virar notificação.** O IGSID do
 *    Instagram tem 17 dígitos e chegaria ao discador como um número que não
 *    existe.
 * 3. **A falha VOLTA.** Este aviso não é best-effort como os outros do
 *    sistema: ele É a ação, e quem clicou fica olhando o aparelho.
 */
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/NtfyIntegration", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../NtfyIntegrationService", () => ({
  publicar: jest.fn()
}));

import EnviarNumeroParaNtfyService from "../EnviarNumeroParaNtfyService";
import Ticket from "../../../models/Ticket";
import NtfyIntegration from "../../../models/NtfyIntegration";
import { publicar } from "../NtfyIntegrationService";

const mock = (fn: any) => fn as jest.Mock;

const integracao = (dados: any = {}) => ({
  serverUrl: "https://ntfy.sh",
  topic: "crm-abc",
  token: null,
  active: true,
  ...dados
});

const ticket = (dados: any = {}) => ({
  id: 42,
  uuid: "abc-123",
  isGroup: false,
  contact: { id: 9, name: "Carlos Silva", number: "5511915656962" },
  ...dados
});

describe("EnviarNumeroParaNtfyService", () => {
  beforeEach(() => {
    mock(NtfyIntegration.findOne).mockResolvedValue(integracao());
    mock(Ticket.findOne).mockResolvedValue(ticket());
    mock(publicar).mockResolvedValue({ ok: true });
    process.env.FRONTEND_URL = "https://atende.exemplo.com.br";
  });

  it("publica o número no tópico da empresa", async () => {
    const r = await EnviarNumeroParaNtfyService({
      companyId: 21,
      ticketId: 42
    });

    expect(r.ok).toBe(true);
    expect(r.numero).toBe("+55 11 91565-6962");

    const enviado = mock(publicar).mock.calls[0][0];
    expect(enviado.topic).toBe("crm-abc");
    // O corpo é só o número — é o que faz o copiar servir.
    expect(enviado.message).toBe("+55 11 91565-6962");
    expect(enviado.title).toBe("Carlos Silva");
    expect(enviado.click).toBe("tel:+5511915656962");
  });

  /*
   * O `companyId` no WHERE, não numa conferência depois. É a diferença entre
   * um id trocado não achar nada e mandar o telefone do cliente de outro
   * assinante para o celular desta empresa.
   */
  it("procura o ticket DENTRO da empresa", async () => {
    await EnviarNumeroParaNtfyService({ companyId: 21, ticketId: 42 });

    expect(mock(Ticket.findOne).mock.calls[0][0].where).toEqual({
      id: 42,
      companyId: 21
    });
  });

  it("sem configuração, diz isso em vez de falhar calado", async () => {
    mock(NtfyIntegration.findOne).mockResolvedValue(null);

    const r = await EnviarNumeroParaNtfyService({
      companyId: 21,
      ticketId: 42
    });

    expect(r.ok).toBe(false);
    expect(r.motivo).toBe("sem_integracao");
    expect(publicar).not.toHaveBeenCalled();
  });

  it("desligada não publica", async () => {
    mock(NtfyIntegration.findOne).mockResolvedValue(
      integracao({ active: false })
    );

    const r = await EnviarNumeroParaNtfyService({
      companyId: 21,
      ticketId: 42
    });

    expect(r.motivo).toBe("desligada");
    expect(publicar).not.toHaveBeenCalled();
  });

  /*
   * O caso que a régua de dígitos existe para pegar: a notificação chegaria,
   * a pessoa apertaria ligar, e o discador abriria com um IGSID.
   */
  it("RECUSA o contato do Instagram, que não tem telefone", async () => {
    mock(Ticket.findOne).mockResolvedValue(
      ticket({
        contact: { id: 9, name: "@loja", number: "17841449794283839" }
      })
    );

    const r = await EnviarNumeroParaNtfyService({
      companyId: 21,
      ticketId: 42
    });

    expect(r.motivo).toBe("numero_invalido");
    expect(publicar).not.toHaveBeenCalled();
  });

  it("grupo não tem para quem ligar", async () => {
    mock(Ticket.findOne).mockResolvedValue(ticket({ isGroup: true }));

    const r = await EnviarNumeroParaNtfyService({
      companyId: 21,
      ticketId: 42
    });

    expect(r.motivo).toBe("grupo");
    expect(publicar).not.toHaveBeenCalled();
  });

  it("ticket que não é da empresa devolve sem contato", async () => {
    mock(Ticket.findOne).mockResolvedValue(null);

    const r = await EnviarNumeroParaNtfyService({
      companyId: 21,
      ticketId: 42
    });

    expect(r.motivo).toBe("sem_contato");
  });

  /*
   * A recusa do servidor não vira sucesso silencioso: o motivo sobe para a
   * tela, senão a pessoa espera uma notificação que nunca vem.
   */
  it("a recusa do servidor volta com o detalhe", async () => {
    mock(publicar).mockResolvedValue({ ok: false, erro: "403 forbidden" });

    const r = await EnviarNumeroParaNtfyService({
      companyId: 21,
      ticketId: 42
    });

    expect(r.ok).toBe(false);
    expect(r.motivo).toBe("recusado_pelo_servidor");
    expect(r.detalhe).toBe("403 forbidden");
  });

  /*
   * Mesma régua do `{{link}}` da O.S.: sem `FRONTEND_URL`, o botão "Abrir no
   * CRM" não é oferecido, em vez de apontar para `undefined/tickets/...`.
   */
  it("sem FRONTEND_URL, não oferece o botão de abrir no CRM", async () => {
    process.env.FRONTEND_URL = "";

    await EnviarNumeroParaNtfyService({ companyId: 21, ticketId: 42 });

    expect(mock(publicar).mock.calls[0][0].actions).not.toMatch(/CRM/);
  });
});
