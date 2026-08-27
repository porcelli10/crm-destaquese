/*
 * O lead do CRM entrando num público personalizado da Meta.
 *
 * Dois comportamentos que precisam sobreviver a qualquer refactor:
 *
 *   1. **nunca lança** — roda no meio de uma automação do Kanban, junto de
 *      mandar template e mover card; um erro ao alimentar um público não pode
 *      derrubar o resto nem o movimento do card;
 *   2. **o dado nunca sai em claro** — é exigência dos Termos de Públicos
 *      Personalizados, e mandar cru é o erro que FUNCIONA (a API aceita) e só
 *      aparece numa auditoria.
 */
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/MetaCredential", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/MetaAdAccount", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../metaAudiencesApi", () => ({
  __esModule: true,
  adicionarAoPublico: jest.fn(),
  motivoDoErroDePublico: jest.fn((e: any) => String(e?.message || e))
}));

import EnviarContatoParaPublicoService from "../EnviarContatoParaPublicoService";
import Ticket from "../../../models/Ticket";
import MetaCredential from "../../../models/MetaCredential";
import MetaAdAccount from "../../../models/MetaAdAccount";
import { adicionarAoPublico } from "../metaAudiencesApi";

const acharTicket = Ticket.findOne as unknown as jest.Mock;
const acharCredencial = MetaCredential.findOne as unknown as jest.Mock;
const acharConta = MetaAdAccount.findOne as unknown as jest.Mock;
const enviar = adicionarAoPublico as unknown as jest.Mock;

const TICKET = {
  id: 49860,
  contactId: 100380,
  contact: {
    number: "5511915656269",
    email: "carlos@exemplo.com",
    name: "Carlos Carrilho"
  }
};

beforeEach(() => {
  jest.clearAllMocks();
  acharTicket.mockResolvedValue(TICKET);
  acharConta.mockResolvedValue(null);
  acharCredencial.mockResolvedValue({ id: 1, companyId: 1, accessToken: "TOK" });
  enviar.mockResolvedValue({ recebidos: 1 });
});

const chamar = () =>
  EnviarContatoParaPublicoService({
    ticketId: 49860,
    companyId: 1,
    audienceId: "120248079318500728"
  });

describe("o envio", () => {
  it("manda o contato para o público escolhido", async () => {
    const r = await chamar();

    expect(r.enviado).toBe(true);
    expect(enviar).toHaveBeenCalledWith(
      "TOK",
      "120248079318500728",
      expect.objectContaining({
        schema: ["PHONE", "EMAIL", "FN", "LN", "COUNTRY"]
      })
    );
  });

  it("NUNCA manda telefone, e-mail ou nome em claro", async () => {
    await chamar();

    const payload = JSON.stringify(enviar.mock.calls[0][2]);
    expect(payload).not.toContain("5511915656269");
    expect(payload).not.toContain("carlos@exemplo.com");
    expect(payload).not.toContain("Carlos");
    expect(payload).not.toContain("carlos");
    // E o que vai é hash hexadecimal de 64 caracteres.
    expect(enviar.mock.calls[0][2].data[0][0]).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe("as desistências, todas sem lançar", () => {
  it("sem público escolhido", async () => {
    const r = await EnviarContatoParaPublicoService({
      ticketId: 49860,
      companyId: 1,
      audienceId: ""
    });

    expect(r).toEqual({ enviado: false, motivo: expect.any(String) });
    expect(enviar).not.toHaveBeenCalled();
  });

  it("sem credencial da Meta", async () => {
    acharCredencial.mockResolvedValue(null);

    const r = await chamar();

    expect(r.enviado).toBe(false);
    expect(r.motivo).toContain("credencial");
    expect(enviar).not.toHaveBeenCalled();
  });

  it("contato sem telefone nem e-mail", async () => {
    acharTicket.mockResolvedValue({
      ...TICKET,
      contact: { number: "", email: "", name: "Sem contato" }
    });

    const r = await chamar();

    expect(r.enviado).toBe(false);
    expect(enviar).not.toHaveBeenCalled();
  });

  it("a Meta recusando NÃO derruba a automação", async () => {
    // Este é o ponto: a exceção morre aqui e vira motivo. Se ela subir,
    // arrastar o card falha por causa de um público de remarketing.
    enviar.mockRejectedValue(new Error("(#200) permissão insuficiente"));

    const r = await chamar();

    expect(r.enviado).toBe(false);
    expect(r.motivo).toContain("permissão");
  });

  it("atendimento inexistente", async () => {
    acharTicket.mockResolvedValue(null);

    const r = await chamar();

    expect(r.enviado).toBe(false);
    expect(enviar).not.toHaveBeenCalled();
  });
});

describe("a credencial", () => {
  it("a conta VINCULADA vem antes da credencial da empresa", async () => {
    // A credencial pode ser de outra empresa — a Destaque-se rodando anúncios
    // para o cliente. Mesma ordem do SendTicketConversionService.
    acharConta.mockResolvedValue({
      adAccountId: "act_1",
      credential: { id: 9, companyId: 99, accessToken: "TOKEN_DA_CONTA" }
    });

    await chamar();

    expect(enviar.mock.calls[0][0]).toBe("TOKEN_DA_CONTA");
    expect(acharCredencial).not.toHaveBeenCalled();
  });
});
