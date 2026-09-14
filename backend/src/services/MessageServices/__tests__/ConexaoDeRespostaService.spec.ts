/*
 * A régua: a API externa responde por onde o cliente ESCREVEU POR ÚLTIMO.
 *
 * Dois casos reais de 2026-09-14 travados aqui:
 * - Maxtec (empresa 28), dois números de WhatsApp: o agente respondia com o
 *   token do número 70 a quem tinha escrito no 71 — 131047 e um ticket
 *   fantasma "fora da janela" na conexão errada;
 * - Empresa 1, Instagram: o IGSID mandado pela Cloud API, 200 e 131026 depois.
 */
jest.mock("../../../models/Contact", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));

import ConexaoDeRespostaService from "../ConexaoDeRespostaService";
import Contact from "../../../models/Contact";
import Ticket from "../../../models/Ticket";
import Message from "../../../models/Message";
import Whatsapp from "../../../models/Whatsapp";

const mock = (fn: any) => fn as jest.Mock;

const NUMERO = "5511981501317";
const conexaoDoToken: any = { id: 70, companyId: 28, channel: "official" };
const outraConexao: any = { id: 71, companyId: 28, channel: "official" };

beforeEach(() => {
  jest.clearAllMocks();
  mock(Contact.findOne).mockResolvedValue({ id: 195452, number: NUMERO });
  mock(Ticket.findAll).mockResolvedValue([
    { id: 94526, whatsappId: 71 },
    { id: 102247, whatsappId: 70 }
  ]);
  mock(Whatsapp.findByPk).mockResolvedValue(outraConexao);
});

describe("responde por onde o cliente escreveu por último", () => {
  it("dois números da mesma empresa: vai pela conexão da última mensagem recebida", async () => {
    mock(Message.findOne).mockResolvedValue({ ticketId: 94526 });

    const r = await ConexaoDeRespostaService({
      number: NUMERO,
      companyId: 28,
      conexaoDoToken
    });

    expect(r.whatsapp).toBe(outraConexao);
    expect(r.contact).toEqual(expect.objectContaining({ id: 195452 }));
    expect(Whatsapp.findByPk).toHaveBeenCalledWith(71);
  });

  it("a última RECEBIDA decide — a resposta que falhou na conexão errada não conta", async () => {
    // Só `fromMe: false` entra na busca: senão o próprio envio recusado
    // (fromMe, na conexão 70) seria "a última mensagem" e travaria o desvio.
    mock(Message.findOne).mockResolvedValue({ ticketId: 94526 });

    await ConexaoDeRespostaService({ number: NUMERO, companyId: 28, conexaoDoToken });

    const chamada = mock(Message.findOne).mock.calls[0][0];
    expect(chamada.where).toEqual(
      expect.objectContaining({ companyId: 28, fromMe: false })
    );
    expect(chamada.order).toEqual([["createdAt", "DESC"]]);
  });

  it("o contato é procurado por todas as grafias do 9º dígito, na empresa do token", async () => {
    mock(Message.findOne).mockResolvedValue(null);

    await ConexaoDeRespostaService({ number: "551181501317", companyId: 28, conexaoDoToken });

    const where = mock(Contact.findOne).mock.calls[0][0].where;
    expect(where.companyId).toBe(28);
    // `Op.in` é um Symbol: Object.values não o enxerga.
    const [opIn] = Object.getOwnPropertySymbols(where.number);
    const grafias = where.number[opIn] as string[];
    expect(grafias).toEqual(expect.arrayContaining(["551181501317", "5511981501317"]));
  });

  it("Instagram: o IGSID vai pela conexão de Instagram", async () => {
    const instagram: any = { id: 74, companyId: 1, channel: "instagram" };
    const tokenWhatsapp: any = { id: 36, companyId: 1, channel: "official" };
    mock(Contact.findOne).mockResolvedValue({ id: 201643, number: "1762770565008265" });
    mock(Ticket.findAll).mockResolvedValue([{ id: 101377, whatsappId: 74 }]);
    mock(Message.findOne).mockResolvedValue({ ticketId: 101377 });
    mock(Whatsapp.findByPk).mockResolvedValue(instagram);

    const r = await ConexaoDeRespostaService({
      number: "1762770565008265",
      companyId: 1,
      conexaoDoToken: tokenWhatsapp
    });

    expect(r.whatsapp).toBe(instagram);
  });
});

describe("sem desvio, vale a conexão do token", () => {
  it("número que não é contato da empresa", async () => {
    mock(Contact.findOne).mockResolvedValue(null);

    const r = await ConexaoDeRespostaService({ number: NUMERO, companyId: 28, conexaoDoToken });

    expect(r).toEqual({ whatsapp: conexaoDoToken, contact: null });
    expect(Message.findOne).not.toHaveBeenCalled();
  });

  it("contato que nunca escreveu (a empresa está iniciando a conversa)", async () => {
    mock(Message.findOne).mockResolvedValue(null);

    const r = await ConexaoDeRespostaService({ number: NUMERO, companyId: 28, conexaoDoToken });

    expect(r).toEqual({ whatsapp: conexaoDoToken, contact: null });
  });

  it("a última recebida já é na conexão do token", async () => {
    mock(Message.findOne).mockResolvedValue({ ticketId: 102247 });

    const r = await ConexaoDeRespostaService({ number: NUMERO, companyId: 28, conexaoDoToken });

    expect(r).toEqual({ whatsapp: conexaoDoToken, contact: null });
    expect(Whatsapp.findByPk).not.toHaveBeenCalled();
  });

  it("conexão de outra empresa nunca é usada", async () => {
    mock(Message.findOne).mockResolvedValue({ ticketId: 94526 });
    mock(Whatsapp.findByPk).mockResolvedValue({ id: 71, companyId: 99, channel: "official" });

    const r = await ConexaoDeRespostaService({ number: NUMERO, companyId: 28, conexaoDoToken });

    expect(r.whatsapp).toBe(conexaoDoToken);
  });
});
