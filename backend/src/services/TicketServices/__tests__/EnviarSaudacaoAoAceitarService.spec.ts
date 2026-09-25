/*
 * A saudação que sai ao aceitar.
 *
 * O que estes testes protegem é o SILÊNCIO e o seu oposto: quase todo defeito
 * possível aqui é uma mensagem que não sai (e ninguém descobre por quê) ou uma
 * que sai onde não devia — e aí já chegou ao cliente da loja.
 */
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/User", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../WbotServices/SendWhatsAppMessage", () => ({
  __esModule: true,
  default: jest.fn(async () => ({}))
}));
jest.mock("../../MessageServices/UltimaEntradaDoTicketService", () => ({
  __esModule: true,
  default: jest.fn(async () => new Date())
}));

import EnviarSaudacaoAoAceitarService from "../EnviarSaudacaoAoAceitarService";
import Setting from "../../../models/Setting";
import User from "../../../models/User";
import SendWhatsAppMessage from "../../WbotServices/SendWhatsAppMessage";
import ultimaEntradaDoTicket from "../../MessageServices/UltimaEntradaDoTicketService";

const mock = (fn: any) => fn as jest.Mock;

const ticketFake = (extra: any = {}): any => ({
  id: 42,
  isGroup: false,
  contact: { name: "Maria Souza" },
  whatsapp: { channel: "official" },
  ...extra
});

const ligada = (texto: string | null = "Bem-vindo!") => [
  { key: "sendGreetingAccepted", value: "enabled" },
  ...(texto === null ? [] : [{ key: "greetingAcceptedMessage", value: texto }])
];

beforeEach(() => {
  jest.clearAllMocks();
  mock(Setting.findAll).mockResolvedValue(ligada());
  mock(User.findOne).mockResolvedValue({
    id: 7,
    name: "Hellen Ferreira",
    acceptGreeting: null
  });
  mock(ultimaEntradaDoTicket).mockResolvedValue(new Date());
});

describe("quando manda", () => {
  it("manda o texto da empresa, como envio automático do sistema", async () => {
    const r = await EnviarSaudacaoAoAceitarService({
      ticket: ticketFake(),
      companyId: 1,
      userId: 7
    });

    expect(r.enviada).toBe(true);
    const chamada = mock(SendWhatsAppMessage).mock.calls[0][0];
    expect(chamada.body).toBe("Bem-vindo!");
    /*
     * `system`, e não o atendente: a pessoa não escreveu isto. Creditá-la a
     * ela faria o relatório celular × CRM contar um aceite como resposta
     * humana pelo painel — o indicador de adoção subiria sozinho.
     */
    expect(chamada.autor).toEqual({ origin: "system" });
  });

  it("o texto do ATENDENTE vence o da empresa", async () => {
    mock(User.findOne).mockResolvedValue({
      id: 7,
      name: "Hellen Ferreira",
      acceptGreeting: "📲 Aqui é a Hellen!"
    });

    await EnviarSaudacaoAoAceitarService({
      ticket: ticketFake(),
      companyId: 1,
      userId: 7
    });

    expect(mock(SendWhatsAppMessage).mock.calls[0][0].body).toBe(
      "📲 Aqui é a Hellen!"
    );
  });

  it("resolve o nome do atendente e o do cliente nas variáveis", async () => {
    mock(Setting.findAll).mockResolvedValue(
      ligada("Olá {{firstName}}! Sou {{primeiroNomeAtendente}} ({{atendente}}).")
    );

    await EnviarSaudacaoAoAceitarService({
      ticket: ticketFake(),
      companyId: 1,
      userId: 7
    });

    expect(mock(SendWhatsAppMessage).mock.calls[0][0].body).toBe(
      "Olá Maria! Sou Hellen (Hellen Ferreira)."
    );
  });

  it("fora do canal oficial nem pergunta pela janela de 24h", async () => {
    const r = await EnviarSaudacaoAoAceitarService({
      ticket: ticketFake({ whatsapp: { channel: "uazapi" } }),
      companyId: 1,
      userId: 7
    });

    expect(r.enviada).toBe(true);
    expect(mock(ultimaEntradaDoTicket)).not.toHaveBeenCalled();
  });
});

describe("quando NÃO manda", () => {
  it("com o interruptor desligado", async () => {
    mock(Setting.findAll).mockResolvedValue([
      { key: "sendGreetingAccepted", value: "disabled" },
      { key: "greetingAcceptedMessage", value: "Bem-vindo!" }
    ]);

    const r = await EnviarSaudacaoAoAceitarService({
      ticket: ticketFake(),
      companyId: 1,
      userId: 7
    });

    expect(r).toEqual({ enviada: false, motivo: "desligada" });
    expect(mock(SendWhatsAppMessage)).not.toHaveBeenCalled();
  });

  /*
   * Duas das 59 empresas não têm a chave gravada. Sem esta regra elas
   * passariam a mandar saudação no dia do deploy, sem ninguém ter pedido.
   */
  it("com a empresa que não tem a chave nenhuma", async () => {
    mock(Setting.findAll).mockResolvedValue([]);

    const r = await EnviarSaudacaoAoAceitarService({
      ticket: ticketFake(),
      companyId: 1,
      userId: 7
    });

    expect(r.motivo).toBe("desligada");
    expect(mock(SendWhatsAppMessage)).not.toHaveBeenCalled();
  });

  it("ligada e sem texto em lugar nenhum", async () => {
    mock(Setting.findAll).mockResolvedValue(ligada(null));

    const r = await EnviarSaudacaoAoAceitarService({
      ticket: ticketFake(),
      companyId: 1,
      userId: 7
    });

    expect(r).toEqual({ enviada: false, motivo: "sem_texto" });
    expect(mock(SendWhatsAppMessage)).not.toHaveBeenCalled();
  });

  it("em grupo — não há a quem se apresentar", async () => {
    const r = await EnviarSaudacaoAoAceitarService({
      ticket: ticketFake({ isGroup: true }),
      companyId: 1,
      userId: 7
    });

    expect(r).toEqual({ enviada: false, motivo: "grupo" });
    expect(mock(Setting.findAll)).not.toHaveBeenCalled();
  });

  it("sem atendente — a frase inteira é sobre quem assumiu", async () => {
    const r = await EnviarSaudacaoAoAceitarService({
      ticket: ticketFake(),
      companyId: 1,
      userId: null
    });

    expect(r).toEqual({ enviada: false, motivo: "sem_atendente" });
    expect(mock(SendWhatsAppMessage)).not.toHaveBeenCalled();
  });

  it("com a janela de 24h fechada — a Meta recusaria texto livre", async () => {
    mock(ultimaEntradaDoTicket).mockResolvedValue(
      new Date(Date.now() - 25 * 60 * 60 * 1000)
    );

    const r = await EnviarSaudacaoAoAceitarService({
      ticket: ticketFake(),
      companyId: 1,
      userId: 7
    });

    expect(r).toEqual({ enviada: false, motivo: "janela_fechada" });
    expect(mock(SendWhatsAppMessage)).not.toHaveBeenCalled();
  });

  it("com um contato que nunca escreveu — sem entrada, janela fechada", async () => {
    mock(ultimaEntradaDoTicket).mockResolvedValue(null);

    const r = await EnviarSaudacaoAoAceitarService({
      ticket: ticketFake(),
      companyId: 1,
      userId: 7
    });

    expect(r.motivo).toBe("janela_fechada");
  });
});

describe("o companyId protege a mensagem", () => {
  /*
   * O nome do atendente vai DENTRO de uma mensagem para o cliente. Um id de
   * outra empresa apresentaria alguém que não é desta loja — por isso o
   * escopo entra na BUSCA, nunca numa conferência depois dela.
   */
  it("procura o atendente pela empresa, e desiste se não achar", async () => {
    mock(User.findOne).mockResolvedValue(null);

    const r = await EnviarSaudacaoAoAceitarService({
      ticket: ticketFake(),
      companyId: 1,
      userId: 999
    });

    expect(r).toEqual({ enviada: false, motivo: "sem_atendente" });
    expect(mock(User.findOne).mock.calls[0][0].where).toEqual({
      id: 999,
      companyId: 1
    });
    expect(mock(SendWhatsAppMessage)).not.toHaveBeenCalled();
  });

  it("lê as duas chaves escopadas pela empresa", async () => {
    await EnviarSaudacaoAoAceitarService({
      ticket: ticketFake(),
      companyId: 21,
      userId: 7
    });

    expect(mock(Setting.findAll).mock.calls[0][0].where.companyId).toBe(21);
  });
});

describe("nunca derruba o aceite", () => {
  /*
   * Ele é disparado SEM `await` pelo `UpdateTicketService`: uma rejeição solta
   * derrubaria o processo no Node. A garantia mora aqui dentro, e não em quem
   * chama — é a obrigação que o terceiro chamador esquece.
   */
  it("a falha do envio vira resultado, não exceção", async () => {
    mock(SendWhatsAppMessage).mockRejectedValue(new Error("Meta recusou"));

    const r = await EnviarSaudacaoAoAceitarService({
      ticket: ticketFake(),
      companyId: 1,
      userId: 7
    });

    expect(r).toEqual({ enviada: false, motivo: "falhou" });
  });

  it("a falha da CONSULTA também", async () => {
    mock(Setting.findAll).mockRejectedValue(new Error("banco fora"));

    const r = await EnviarSaudacaoAoAceitarService({
      ticket: ticketFake(),
      companyId: 1,
      userId: 7
    });

    expect(r).toEqual({ enviada: false, motivo: "falhou" });
  });
});
