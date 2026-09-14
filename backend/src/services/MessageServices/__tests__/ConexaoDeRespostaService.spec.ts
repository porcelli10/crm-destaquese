/*
 * O defeito que este arquivo trava: o agente de IA respondia a uma DM do
 * Instagram por `POST /api/messages/send` com o token do WhatsApp, e a rota
 * mandava o IGSID pela Cloud API — a Meta aceitava (200) e recusava depois com
 * 131026. Medido em 2026-09-14 na Empresa 1 (ticket 101379, três `ack 0`).
 */
jest.mock("../../../models/Contact", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: {}
}));

import ConexaoDeRespostaService from "../ConexaoDeRespostaService";
import Contact from "../../../models/Contact";
import Ticket from "../../../models/Ticket";

const mock = (fn: any) => fn as jest.Mock;

const IGSID = "1762770565008265";
const conexaoDoToken: any = { id: 36, companyId: 1, channel: "official" };
const conexaoInstagram: any = { id: 74, companyId: 1, channel: "instagram" };

beforeEach(() => jest.clearAllMocks());

describe("contato de Instagram responde pela conexão de Instagram", () => {
  it("desvia para a conexão do atendimento de Instagram do contato", async () => {
    mock(Contact.findOne).mockResolvedValue({ id: 201643, number: IGSID });
    mock(Ticket.findOne).mockResolvedValue({ whatsapp: conexaoInstagram });

    const r = await ConexaoDeRespostaService({
      number: IGSID,
      companyId: 1,
      conexaoDoToken
    });

    expect(r.whatsapp).toBe(conexaoInstagram);
    expect(r.contact).toEqual(expect.objectContaining({ id: 201643 }));
  });

  it("a busca do atendimento exige conexão de Instagram e a empresa do token", async () => {
    // Sem o `required` o include vira LEFT JOIN e QUALQUER atendimento do
    // contato serviria — inclusive um do WhatsApp, com `whatsapp` nulo.
    mock(Contact.findOne).mockResolvedValue({ id: 5, number: IGSID });
    mock(Ticket.findOne).mockResolvedValue(null);

    await ConexaoDeRespostaService({ number: IGSID, companyId: 1, conexaoDoToken });

    const chamada = mock(Ticket.findOne).mock.calls[0][0];
    expect(chamada.where).toEqual({ contactId: 5, companyId: 1 });
    expect(chamada.include[0]).toEqual(
      expect.objectContaining({
        required: true,
        where: { channel: "instagram" }
      })
    );
  });

  it("o contato é procurado na EMPRESA do token", async () => {
    mock(Contact.findOne).mockResolvedValue(null);

    await ConexaoDeRespostaService({ number: IGSID, companyId: 1, conexaoDoToken });

    expect(Contact.findOne).toHaveBeenCalledWith({
      where: { number: IGSID, companyId: 1 }
    });
  });
});

describe("sem desvio, vale a conexão do token", () => {
  it("número que não é contato da empresa", async () => {
    mock(Contact.findOne).mockResolvedValue(null);

    const r = await ConexaoDeRespostaService({
      number: "5511915656962",
      companyId: 1,
      conexaoDoToken
    });

    expect(r.whatsapp).toBe(conexaoDoToken);
    expect(r.contact).toBeNull();
    expect(Ticket.findOne).not.toHaveBeenCalled();
  });

  it("contato de WhatsApp, sem atendimento de Instagram", async () => {
    mock(Contact.findOne).mockResolvedValue({ id: 9, number: "5511915656962" });
    mock(Ticket.findOne).mockResolvedValue(null);

    const r = await ConexaoDeRespostaService({
      number: "5511915656962",
      companyId: 1,
      conexaoDoToken
    });

    expect(r.whatsapp).toBe(conexaoDoToken);
    expect(r.contact).toBeNull();
  });

  it("token que JÁ é de Instagram não consulta nada", async () => {
    const r = await ConexaoDeRespostaService({
      number: IGSID,
      companyId: 1,
      conexaoDoToken: conexaoInstagram
    });

    expect(r.whatsapp).toBe(conexaoInstagram);
    expect(Contact.findOne).not.toHaveBeenCalled();
  });
});
