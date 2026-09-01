/*
 * A cadência da coluna do Kanban.
 *
 * Dois grupos, e o segundo é o que impede o defeito caro: uma sequência
 * agendada não sabe o que aconteceu depois que foi agendada, e o que costuma
 * acontecer é alguém responder. O caso real está registrado no repositório do
 * agente (Claudio/iC Store, 31/07): o follow-up cutucou três vezes por cima do
 * atendente.
 */
const add = jest.fn();
const ticketTagFindOne = jest.fn();
const messageFindOne = jest.fn();

jest.mock("../../../libs/cadenciaQueue", () => ({
  __esModule: true,
  default: { add: (...a: any[]) => add(...a) }
}));

jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findOne: (...a: any[]) => ticketTagFindOne(...a) }
}));

jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findOne: (...a: any[]) => messageFindOne(...a) }
}));

jest.mock("../../TicketServices/ShowTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));

jest.mock("../../WbotServices/SendWhatsAppMessage", () => ({
  __esModule: true,
  default: jest.fn()
}));

jest.mock("../../SmsServices/SendSmsService", () => ({
  __esModule: true,
  default: jest.fn()
}));

jest.mock("../../EmailServices/SendEmailService", () => ({
  __esModule: true,
  default: jest.fn()
}));

jest.mock("../../TemplateServices/EnviarTemplatePeloCanal", () => ({
  __esModule: true,
  default: jest.fn(),
  CANAIS_COM_TEMPLATE: ["official", "iasolution"]
}));

jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import {
  agendarCadencia,
  dispararEtapaDaCadencia
} from "../CadenciaDaColunaService";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import SendSmsService from "../../SmsServices/SendSmsService";

const mostrarTicket = ShowTicketService as jest.Mock;
const mandarSms = SendSmsService as jest.Mock;

const ticketCom = (contact: any) => ({ id: 42, contact });

describe("agendarCadencia", () => {
  beforeEach(() => jest.clearAllMocks());

  it("põe um job por canal, com o atraso de cada um", async () => {
    const n = await agendarCadencia({
      companyId: 1,
      ticket: ticketCom({ number: "5511999998888", email: "a@b.com" }),
      tagId: 7,
      acao: {
        channels: [
          { channel: "whatsapp", delayMinutes: 0, message: "oi" },
          { channel: "sms", delayMinutes: 30, message: "promo" },
          { channel: "email", delayMinutes: 120, subject: "S", message: "T" }
        ]
      }
    });

    expect(n).toBe(3);
    expect(add).toHaveBeenCalledTimes(3);

    const atrasos = add.mock.calls.map(c => c[2].delay);
    expect(atrasos).toEqual([0, 30 * 60 * 1000, 120 * 60 * 1000]);

    // O `tagId` viaja com a etapa: é ele que a guarda usa para saber se o card
    // ainda está na coluna quando a etapa finalmente dispara.
    expect(add.mock.calls[0][1].tagId).toBe(7);
  });

  /*
   * Pular no AGENDAMENTO e não na hora de disparar: senão a fila carregaria
   * uma etapa que só existe para falhar duas horas depois.
   */
  it("pula o canal que não alcança o contato", async () => {
    const n = await agendarCadencia({
      companyId: 1,
      ticket: ticketCom({ number: "5511999998888", email: "" }),
      tagId: 7,
      acao: {
        channels: [
          { channel: "sms", delayMinutes: 0, message: "x" },
          { channel: "email", delayMinutes: 60, subject: "S", message: "T" }
        ]
      }
    });

    expect(n).toBe(1);
    expect(add.mock.calls[0][1].canal.channel).toBe("sms");
  });

  it("sem canal nenhum não agenda nada e devolve zero", async () => {
    expect(
      await agendarCadencia({
        companyId: 1,
        ticket: ticketCom({ number: "5511999998888" }),
        acao: { channels: [] }
      })
    ).toBe(0);

    expect(add).not.toHaveBeenCalled();
  });

  /*
   * Roda no meio da fila de ações, entre mandar template e mover card: um erro
   * ao AGENDAR não pode derrubar o que já aconteceu.
   */
  it("nunca lança", async () => {
    add.mockRejectedValueOnce(new Error("redis fora"));

    await expect(
      agendarCadencia({
        companyId: 1,
        ticket: ticketCom({ number: "5511999998888" }),
        acao: { channels: [{ channel: "sms", message: "x" }] }
      })
    ).resolves.toBe(0);
  });
});

describe("dispararEtapaDaCadencia — as guardas", () => {
  const etapa = (over: any = {}) => ({
    companyId: 1,
    ticketId: 42,
    tagId: 7,
    canal: { channel: "sms", message: "promo" },
    iniciadaEm: "2026-09-01T10:00:00.000Z",
    pararSeResponder: true,
    ...over
  });

  beforeEach(() => {
    jest.clearAllMocks();
    ticketTagFindOne.mockResolvedValue({ id: 1 });
    messageFindOne.mockResolvedValue(null);
    mostrarTicket.mockResolvedValue(
      ticketCom({ number: "5511999998888", email: "a@b.com" })
    );
    mandarSms.mockResolvedValue({ ok: true, segmentos: 1 });
  });

  it("dispara quando o card está na coluna e ninguém respondeu", async () => {
    await dispararEtapaDaCadencia(etapa() as any);

    expect(mandarSms).toHaveBeenCalled();
  });

  it("CANCELA quando o card saiu da coluna", async () => {
    ticketTagFindOne.mockResolvedValue(null);

    await dispararEtapaDaCadencia(etapa() as any);

    expect(mandarSms).not.toHaveBeenCalled();
  });

  it("CANCELA quando o cliente respondeu depois do início", async () => {
    messageFindOne.mockResolvedValue({ id: 9 });

    await dispararEtapaDaCadencia(etapa() as any);

    expect(mandarSms).not.toHaveBeenCalled();
  });

  it("com a guarda de resposta desligada, nem pergunta ao banco", async () => {
    await dispararEtapaDaCadencia(etapa({ pararSeResponder: false }) as any);

    expect(messageFindOne).not.toHaveBeenCalled();
    expect(mandarSms).toHaveBeenCalled();
  });

  /*
   * `Contact.number` nem sempre é telefone: no Instagram Direct guarda o
   * IGSID, de 17 dígitos, que passaria na validação de 10 do SendSmsService — e
   * o provedor cobraria a tentativa.
   */
  it("não manda SMS para IGSID do Instagram", async () => {
    mostrarTicket.mockResolvedValue(ticketCom({ number: "17841449794283839" }));

    await dispararEtapaDaCadencia(etapa() as any);

    expect(mandarSms).not.toHaveBeenCalled();
  });

  it("nunca lança, mesmo com o envio estourando", async () => {
    mandarSms.mockRejectedValue(new Error("provedor fora"));

    await expect(dispararEtapaDaCadencia(etapa() as any)).resolves.toBeUndefined();
  });
});
