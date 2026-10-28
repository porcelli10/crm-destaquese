jest.mock("../../../models/SatisfactionSurvey", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), update: jest.fn() }
}));
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../MessageServices/CreateMessageService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../WABAServices/whatsappOfficialApi", () => ({
  sendOfficialText: jest.fn()
}));
jest.mock("../../../helpers/Mustache", () => ({
  __esModule: true,
  default: (texto: string) => texto
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import SatisfactionSurvey from "../../../models/SatisfactionSurvey";
import Setting from "../../../models/Setting";
import CreateMessageService from "../../MessageServices/CreateMessageService";
import { sendOfficialText } from "../../WABAServices/whatsappOfficialApi";
import ResponderPesquisaDeSatisfacaoService from "../ResponderPesquisaDeSatisfacaoService";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 7;
const contato = { id: 50, number: "5511999999999" } as any;
const whatsapp = { id: 3 } as any;

const pesquisaEmAberto = () => {
  const p = { id: 11, ticketId: 900, userId: 40, update: jest.fn() };
  mock(SatisfactionSurvey.findOne).mockResolvedValue(p);
  return p;
};

const responder = (msg: any) =>
  ResponderPesquisaDeSatisfacaoService({
    companyId: EMPRESA,
    whatsapp,
    contact: contato,
    msg: { id: "wamid.RESP", ...msg }
  });

beforeEach(() => {
  jest.clearAllMocks();
  mock(SatisfactionSurvey.update).mockResolvedValue([1]);
  mock(Setting.findOne).mockResolvedValue(null);
  mock(sendOfficialText).mockResolvedValue("wamid.OBRIGADO");
});

describe("ResponderPesquisaDeSatisfacaoService", () => {
  it("sem pesquisa em aberto, a mensagem segue o caminho normal", async () => {
    mock(SatisfactionSurvey.findOne).mockResolvedValue(null);

    expect(await responder({ text: { body: "5" } })).toEqual({ consumida: false });
    expect(SatisfactionSurvey.update).not.toHaveBeenCalled();
    expect(CreateMessageService).not.toHaveBeenCalled();
  });

  it("procura só a pesquisa DESTE contato, desta empresa, ainda válida", async () => {
    mock(SatisfactionSurvey.findOne).mockResolvedValue(null);
    await responder({ text: { body: "5" } });

    const where = mock(SatisfactionSurvey.findOne).mock.calls[0][0].where;
    expect(where.companyId).toBe(EMPRESA);
    expect(where.contactId).toBe(50);
    expect(where.answeredAt).toBeNull();
  });

  it("a nota da lista é gravada, entra na conversa avaliada e agradece", async () => {
    pesquisaEmAberto();

    const consumiu = await responder({
      type: "interactive",
      interactive: {
        list_reply: { id: "pesquisa_nota_4", title: "4 - Bom" }
      }
    });

    expect(consumiu).toEqual({ consumida: true });
    const [valores, opcoes] = mock(SatisfactionSurvey.update).mock.calls[0];
    expect(valores.rate).toBe(4);
    // Condicional: duas respostas juntas não gravam duas notas.
    expect(opcoes.where).toEqual({ id: 11, answeredAt: null });

    const resposta = mock(CreateMessageService).mock.calls[0][0].messageData;
    expect(resposta.ticketId).toBe(900);
    expect(resposta.fromMe).toBe(false);
    expect(resposta.body).toBe("4 - Bom");

    expect(sendOfficialText).toHaveBeenCalledWith(
      expect.objectContaining({ to: "5511999999999" })
    );
  });

  it("o número digitado também vale", async () => {
    pesquisaEmAberto();
    expect(await responder({ text: { body: " 5 " } })).toEqual({ consumida: true });
    expect(mock(SatisfactionSurvey.update).mock.calls[0][0].rate).toBe(5);
  });

  /*
   * Quem escreveu outra coisa começou outra conversa: a pesquisa é encerrada
   * e um "3" mandado depois não pode virar nota.
   */
  it("mensagem que não é nota encerra a pesquisa e segue normal — de volta para quem atendeu", async () => {
    const p = pesquisaEmAberto();

    expect(await responder({ text: { body: "quero 3 capinhas" } })).toEqual({
      consumida: false,
      reabrirPara: 40
    });
    expect(p.update).toHaveBeenCalledWith(
      expect.objectContaining({ expiresAt: expect.any(Date) })
    );
    expect(SatisfactionSurvey.update).not.toHaveBeenCalled();
    expect(CreateMessageService).not.toHaveBeenCalled();
  });

  it("se outra resposta já gravou a nota, esta segue como mensagem comum", async () => {
    pesquisaEmAberto();
    mock(SatisfactionSurvey.update).mockResolvedValue([0]);

    expect(await responder({ text: { body: "5" } })).toEqual({ consumida: false });
    expect(CreateMessageService).not.toHaveBeenCalled();
  });

  it("falhar ao agradecer não desfaz a nota", async () => {
    pesquisaEmAberto();
    mock(sendOfficialText).mockRejectedValue(new Error("janela"));

    expect(await responder({ text: { body: "2" } })).toEqual({ consumida: true });
    expect(mock(SatisfactionSurvey.update).mock.calls[0][0].rate).toBe(2);
  });

  it("pesquisa fechada por automação (sem atendente) segue normal sem dono", async () => {
    mock(SatisfactionSurvey.findOne).mockResolvedValue({ id: 12, ticketId: 901, userId: null, update: jest.fn() });
    expect(await responder({ text: { body: "foi encerrado?" } })).toEqual({ consumida: false, reabrirPara: null });
  });

  it("nunca lança: erro de banco devolve false", async () => {
    mock(SatisfactionSurvey.findOne).mockRejectedValue(new Error("db fora"));
    expect(await responder({ text: { body: "5" } })).toEqual({ consumida: false });
  });
});
