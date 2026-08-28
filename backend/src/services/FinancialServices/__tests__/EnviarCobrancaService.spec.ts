jest.mock("../../../models/FinancialEntry", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findAll: jest.fn(), findByPk: jest.fn() }
}));
jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Company", () => ({ __esModule: true, default: {} }));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));
jest.mock("../../SmsServices/SendSmsService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../WbotServices/SendWhatsAppMessage", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TemplateServices/EnviarTemplatePeloCanal", () => ({
  __esModule: true,
  default: jest.fn(),
  CANAIS_COM_TEMPLATE: ["official", "iasolution"]
}));
jest.mock("../../TicketServices/FindOrCreateTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketServices/ShowTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketServices/AssumirTicketAoEnviarTemplateService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../CobrancaSettingsService", () => ({
  __esModule: true,
  obterMensagemDeCobranca: jest.fn()
}));

import EnviarCobrancaService from "../EnviarCobrancaService";
import AppError from "../../../errors/AppError";
import FinancialEntry from "../../../models/FinancialEntry";
import Contact from "../../../models/Contact";
import Message from "../../../models/Message";
import Ticket from "../../../models/Ticket";
import Whatsapp from "../../../models/Whatsapp";
import SendSmsService from "../../SmsServices/SendSmsService";
import SendWhatsAppMessage from "../../WbotServices/SendWhatsAppMessage";
import EnviarTemplatePeloCanal from "../../TemplateServices/EnviarTemplatePeloCanal";
import FindOrCreateTicketService from "../../TicketServices/FindOrCreateTicketService";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import AssumirTicketAoEnviarTemplateService from "../../TicketServices/AssumirTicketAoEnviarTemplateService";
import { obterMensagemDeCobranca } from "../CobrancaSettingsService";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 23;

/*
 * AppError NAO estende Error, e o jest nao casa a classe de um lancado que nao
 * seja Error: toThrow(AppError) relata "did not throw" mesmo com a promessa
 * rejeitada. Ja documentado no CLAUDE.md; a saida e capturar.
 */
const capturar = (p: Promise<unknown>) => p.catch(e => e);

const lancamento = (extra: any = {}) => ({
  id: 113,
  companyId: EMPRESA,
  type: "receita",
  description: "vidro Infinix smart 8 pro",
  amount: 120,
  dueDate: "2026-08-06",
  contactId: 9,
  chargeCount: 0,
  lastChargedAt: null,
  contact: { id: 9, name: "Erick Souza", number: "5511999998888" },
  company: { id: EMPRESA, name: "Word Tech" },
  update: jest.fn(async function (this: any, d: any) {
    Object.assign(this, d);
    return this;
  }),
  ...extra
});

const CANAIS = { whatsapp: true };

const ticketOficial = {
  id: 555,
  uuid: "abc-uuid",
  whatsapp: { id: 33, channel: "official" }
};

beforeEach(() => {
  jest.clearAllMocks();

  mock(FinancialEntry.findOne).mockResolvedValue(lancamento());
  mock(Ticket.findOne).mockResolvedValue({ id: 555, whatsappId: 33 });
  mock(Whatsapp.findOne).mockResolvedValue({
    id: 33,
    name: "Principal",
    channel: "official"
  });
  mock(Whatsapp.findAll).mockResolvedValue([{ id: 33, name: "Principal" }]);
  mock(Whatsapp.findByPk).mockResolvedValue({
    id: 33,
    name: "Principal",
    channel: "official"
  });
  mock(FindOrCreateTicketService).mockResolvedValue({ id: 555 });
  mock(ShowTicketService).mockResolvedValue(ticketOficial);
  // janela ABERTA por padrao: o cliente escreveu ha uma hora
  mock(Message.findOne).mockResolvedValue({
    createdAt: new Date(Date.now() - 60 * 60 * 1000)
  });
  mock(SendSmsService).mockResolvedValue({ ok: true, segmentos: 1 });
  mock(Contact.findOne).mockResolvedValue({
    id: 42,
    name: "Maria Souza",
    number: "5511911112222"
  });
  /*
   * `clearMocks` do jest.config zera as CHAMADAS, nao a implementacao: sem
   * repor aqui, o mockRejectedValue de um teste vaza para o proximo e o
   * envio "bem-sucedido" passa a falhar sem ninguem ver por que.
   */
  mock(SendWhatsAppMessage).mockResolvedValue({});
  mock(EnviarTemplatePeloCanal).mockResolvedValue(undefined);
  mock(obterMensagemDeCobranca).mockResolvedValue(
    "modelo da loja: {{primeiroNome}} deve {{valor}}"
  );
});

describe("pre-condicoes — estas LANCAM, porque a pessoa precisa corrigir antes", () => {
  it("nenhum canal escolhido", async () => {
    const e = await capturar(
      EnviarCobrancaService({ entryId: 113, companyId: EMPRESA, canais: {} })
    );
    expect(e).toBeInstanceOf(AppError);
  });

  it("lancamento sem cliente vinculado", async () => {
    /*
     * Medido em 28/08/2026: ZERO dos 127 lancamentos da base tinham contato.
     * Sem esta mensagem, o botao simplesmente nao faria nada e ninguem saberia
     * que faltava vincular o cliente.
     */
    mock(FinancialEntry.findOne).mockResolvedValue(
      lancamento({ contactId: null, contact: null })
    );

    const e: any = await capturar(
      EnviarCobrancaService({ entryId: 113, companyId: EMPRESA, canais: CANAIS })
    );
    expect(e).toBeInstanceOf(AppError);
    expect(e.message).toMatch(/cliente/i);
  });

  it("despesa nao e cobravel", async () => {
    mock(FinancialEntry.findOne).mockResolvedValue(lancamento({ type: "despesa" }));

    const e = await capturar(
      EnviarCobrancaService({ entryId: 113, companyId: EMPRESA, canais: CANAIS })
    );
    expect(e).toBeInstanceOf(AppError);
  });

  it("o companyId entra na BUSCA, nao numa checagem depois", async () => {
    // Um id solto cobraria o cliente de outra empresa do CRM.
    await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      canais: CANAIS,
      mensagem: "oi"
    });

    expect(mock(FinancialEntry.findOne).mock.calls[0][0].where).toEqual({
      id: 113,
      companyId: EMPRESA
    });
  });
});

describe("a janela de 24h decide entre texto e template", () => {
  it("aberta: manda texto livre, sem template", async () => {
    const r = await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      canais: CANAIS,
      mensagem: "oi {{primeiroNome}}"
    });

    expect(r.whatsapp?.ok).toBe(true);
    expect(SendWhatsAppMessage).toHaveBeenCalled();
    expect(EnviarTemplatePeloCanal).not.toHaveBeenCalled();
  });

  it("fechada SEM template: nao manda nada e diz por que", async () => {
    mock(Message.findOne).mockResolvedValue({
      createdAt: new Date(Date.now() - 30 * 60 * 60 * 1000)
    });

    const r = await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      canais: CANAIS,
      mensagem: "oi"
    });

    expect(r.whatsapp?.ok).toBe(false);
    expect(r.whatsapp?.motivo).toBe("janela_fechada");
    expect(SendWhatsAppMessage).not.toHaveBeenCalled();
    expect(EnviarTemplatePeloCanal).not.toHaveBeenCalled();
  });

  it("fechada COM template: manda o template", async () => {
    mock(Message.findOne).mockResolvedValue({
      createdAt: new Date(Date.now() - 30 * 60 * 60 * 1000)
    });

    const r = await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      canais: CANAIS,
      mensagem: "oi",
      template: { name: "lembrete_pagamento", languageCode: "pt_BR" }
    });

    expect(r.whatsapp?.ok).toBe(true);
    expect(EnviarTemplatePeloCanal).toHaveBeenCalled();
    expect(SendWhatsAppMessage).not.toHaveBeenCalled();
  });

  it("cliente que NUNCA escreveu esta com a janela fechada", async () => {
    /*
     * E o caso normal da cobranca: a loja fala primeiro. Tratar "nao sei" como
     * aberta faria o CRM tentar texto livre e levar a recusa da Meta, com o
     * lojista achando que a mensagem saiu.
     */
    mock(Message.findOne).mockResolvedValue(null);

    const r = await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      canais: CANAIS,
      mensagem: "oi"
    });

    expect(r.whatsapp?.motivo).toBe("janela_fechada");
  });
});

describe("o carimbo so sobe se alguma mensagem saiu", () => {
  it("sucesso: grava lastChargedAt e soma 1", async () => {
    const entry = lancamento({ chargeCount: 2 });
    mock(FinancialEntry.findOne).mockResolvedValue(entry);

    const r = await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      canais: CANAIS,
      mensagem: "oi"
    });

    expect(entry.update).toHaveBeenCalled();
    expect(entry.update.mock.calls[0][0].chargeCount).toBe(3);
    expect(r.chargeCount).toBe(3);
    expect(r.lastChargedAt).toBeInstanceOf(Date);
  });

  it("tudo falhou: NAO carimba", async () => {
    /*
     * Marcando sempre, a lista diria "cobrado hoje" para uma cobranca que a
     * Meta recusou — e o lojista, confiando na coluna, nao reenviaria. Mesmo
     * cuidado do conversionSentAt, que volta a nulo quando o envio falha.
     */
    mock(Message.findOne).mockResolvedValue(null);
    const entry = lancamento();
    mock(FinancialEntry.findOne).mockResolvedValue(entry);

    const r = await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      canais: { whatsapp: true, sms: false },
      mensagem: "oi"
    });

    expect(entry.update).not.toHaveBeenCalled();
    expect(r.lastChargedAt).toBeNull();
    expect(r.chargeCount).toBe(0);
  });

  it("um canal basta: WhatsApp falha, SMS sai, e o carimbo sobe", async () => {
    mock(Message.findOne).mockResolvedValue(null);
    const entry = lancamento();
    mock(FinancialEntry.findOne).mockResolvedValue(entry);

    const r = await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      canais: { whatsapp: true, sms: true },
      mensagem: "oi"
    });

    expect(r.whatsapp?.ok).toBe(false);
    expect(r.sms?.ok).toBe(true);
    expect(entry.update).toHaveBeenCalled();
  });
});

describe("um canal nao derruba o outro", () => {
  it("WhatsApp recusado pela Meta nao impede o SMS", async () => {
    mock(SendWhatsAppMessage).mockRejectedValue(
      new Error("A janela de 24h com este contato esta fechada.")
    );

    const r = await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      canais: { whatsapp: true, sms: true },
      mensagem: "oi"
    });

    expect(r.whatsapp?.motivo).toBe("recusado");
    // a frase do sender vai a tela: a generica mandaria olhar a pagina de conexoes
    expect(r.whatsapp?.detalhe).toMatch(/janela/i);
    expect(r.sms?.ok).toBe(true);
    expect(SendSmsService).toHaveBeenCalled();
  });

  it("numero descadastrado do SMS vira motivo proprio, nao erro generico", async () => {
    mock(SendSmsService).mockResolvedValue({
      ok: false,
      motivo: "descadastrado",
      segmentos: 0
    });

    const r = await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      canais: { sms: true },
      mensagem: "oi"
    });

    expect(r.sms?.motivo).toBe("descadastrado");
  });
});

describe("quem cobra assume o atendimento", () => {
  it("chama o mesmo servico do disparo de template pelo painel", async () => {
    /*
     * Mandar a primeira mensagem ja e assumir. Ele so promove pending -> open
     * e nunca rouba ticket de outra pessoa — por isso e reuso, e nao uma
     * segunda regra de atribuicao.
     */
    await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      userId: 7,
      canais: CANAIS,
      mensagem: "oi"
    });

    expect(AssumirTicketAoEnviarTemplateService).toHaveBeenCalledWith(
      ticketOficial,
      7,
      EMPRESA
    );
  });

  it("NAO assume quando a mensagem nao saiu", async () => {
    mock(Message.findOne).mockResolvedValue(null);

    await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      userId: 7,
      canais: CANAIS,
      mensagem: "oi"
    });

    expect(AssumirTicketAoEnviarTemplateService).not.toHaveBeenCalled();
  });
});

describe("o texto e renderizado no servidor", () => {
  it("variavel digitada a mao no modal sai substituida, nao literal", async () => {
    await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      canais: { sms: true },
      mensagem: "{{primeiroNome}} deve {{valor}}"
    });

    const { texto } = mock(SendSmsService).mock.calls[0][0];
    expect(texto).toContain("Erick deve");
    expect(texto).not.toContain("{{");
  });

  it("os DOIS canais recebem exatamente o mesmo texto", async () => {
    /*
     * Textos diferentes por canal fariam o cliente receber duas versoes da
     * mesma cobranca.
     */
    await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      canais: { whatsapp: true, sms: true },
      mensagem: "{{primeiroNome}}, {{valor}}"
    });

    expect(mock(SendWhatsAppMessage).mock.calls[0][0].body).toBe(
      mock(SendSmsService).mock.calls[0][0].texto
    );
  });

  it("a mensagem sai marcada como envio do SISTEMA", async () => {
    // Ninguem digitou aquela frase: ela veio do modelo da empresa. O selo da
    // conversa precisa dizer isso, como todo aviso automatico ja diz.
    await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      canais: CANAIS,
      mensagem: "oi"
    });

    expect(mock(SendWhatsAppMessage).mock.calls[0][0].autor).toEqual({
      origin: "system"
    });
  });

  it("sem texto, cai no modelo gravado da empresa", async () => {
    /*
     * A regua automatica vai chamar sem passar mensagem, e o padrao precisa
     * sair de UM lugar so: duas fontes de texto fariam o cliente receber uma
     * frase pelo botao e outra pelo job, com a loja tendo editado so uma.
     */
    await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      canais: CANAIS,
      mensagem: "   "
    });

    expect(obterMensagemDeCobranca).toHaveBeenCalledWith(EMPRESA);
    expect(mock(SendWhatsAppMessage).mock.calls[0][0].body).toContain(
      "modelo da loja: Erick deve"
    );
  });

  it("modelo vazio dos dois lados e recusado, nunca vira balao em branco", async () => {
    mock(obterMensagemDeCobranca).mockResolvedValue("");

    const e = await capturar(
      EnviarCobrancaService({
        entryId: 113,
        companyId: EMPRESA,
        canais: CANAIS,
        mensagem: ""
      })
    );
    expect(e).toBeInstanceOf(AppError);
  });
});

describe("escolher o cliente pelo proprio modal", () => {
  it("GRAVA o contato no lancamento, nao usa de passagem", async () => {
    /*
     * Cobrar sem gravar deixaria o lancamento sem cliente para a proxima vez, e
     * a pessoa reescolheria o mesmo contato a cada cobranca. Medido em 28/08:
     * ZERO dos 127 lancamentos tinham contato, entao este e o caminho normal.
     */
    const entry = lancamento({ contactId: null, contact: null });
    mock(FinancialEntry.findOne).mockResolvedValue(entry);

    await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      canais: CANAIS,
      mensagem: "oi",
      contactId: 42
    });

    expect(entry.update).toHaveBeenCalledWith({ contactId: 42 });
    expect(SendWhatsAppMessage).toHaveBeenCalled();
  });

  it("o companyId entra na BUSCA do contato escolhido", async () => {
    // Um id solto vincularia ao lancamento o cliente de outra empresa do CRM.
    mock(FinancialEntry.findOne).mockResolvedValue(
      lancamento({ contactId: null, contact: null })
    );

    await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      canais: CANAIS,
      mensagem: "oi",
      contactId: 42
    });

    expect(mock(Contact.findOne).mock.calls[0][0].where).toEqual({
      id: 42,
      companyId: EMPRESA
    });
  });

  it("contato de outra empresa e recusado", async () => {
    mock(Contact.findOne).mockResolvedValue(null);
    mock(FinancialEntry.findOne).mockResolvedValue(
      lancamento({ contactId: null, contact: null })
    );

    const e = await capturar(
      EnviarCobrancaService({
        entryId: 113,
        companyId: EMPRESA,
        canais: CANAIS,
        mensagem: "oi",
        contactId: 42
      })
    );

    expect(e).toBeInstanceOf(AppError);
    expect(SendWhatsAppMessage).not.toHaveBeenCalled();
  });

  it("mandar o MESMO contato nao regrava o lancamento", async () => {
    // Escrita a toa a cada cobranca, e um UPDATE que mexeria no updatedAt do
    // lancamento sem nada ter mudado.
    const entry = lancamento();
    mock(FinancialEntry.findOne).mockResolvedValue(entry);

    await EnviarCobrancaService({
      entryId: 113,
      companyId: EMPRESA,
      canais: CANAIS,
      mensagem: "oi",
      contactId: 9
    });

    expect(Contact.findOne).not.toHaveBeenCalled();
    // o unico update e o do carimbo
    expect(entry.update).toHaveBeenCalledTimes(1);
    expect(entry.update.mock.calls[0][0]).toHaveProperty("chargeCount");
  });
});
