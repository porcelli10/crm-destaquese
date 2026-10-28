// Models e serviços mockados por factory — sem Sequelize real e sem banco.
jest.mock("../../../models/Contact", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/ServiceOrder", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../helpers/FindContactByNumber", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../ContactServices/CreateOrUpdateContactService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketServices/FindOrCreateTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import ResolverDestinoDaOsService, {
  abrirAtendimentoParaOs,
  reabrirAtendimentoParaOs,
  telefoneDaOs
} from "../ResolverDestinoDaOsService";
import Contact from "../../../models/Contact";
import Ticket from "../../../models/Ticket";
import Whatsapp from "../../../models/Whatsapp";
import FindContactByNumber from "../../../helpers/FindContactByNumber";
import CreateOrUpdateContactService from "../../ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService from "../../TicketServices/FindOrCreateTicketService";

const mock = (fn: any) => fn as jest.Mock;

const COMPANY = 29;

const os = (extra: any = {}): any => ({
  id: 40,
  companyId: COMPANY,
  number: 17,
  customerName: "jackson",
  customerPhone: "83999256734",
  contactId: null,
  ticketId: null,
  ...extra
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(Ticket.findOne).mockResolvedValue(null);
  mock(Whatsapp.findOne).mockResolvedValue({ id: 52 });
  mock(FindContactByNumber).mockResolvedValue(null);
  mock(CreateOrUpdateContactService).mockResolvedValue({ id: 900 });
  mock(FindOrCreateTicketService).mockResolvedValue({ id: 7000 });
});

describe("telefoneDaOs", () => {
  it("carimba o 55 no número de 11 dígitos digitado no balcão", () => {
    expect(telefoneDaOs("83999256734")).toEqual({ numero: "5583999256734" });
  });

  it("aceita o número gravado com hífen e sem DDI — existe um assim na base", () => {
    // "8399857-3477", O.S. 7 da Leo Cell.
    expect(telefoneDaOs("8399857-3477")).toEqual({ numero: "5583998573477" });
  });

  it("recusa o número sem DDD em vez de adivinhar o da loja", () => {
    // Adivinhar acerta na maioria e manda a O.S. de um cliente para um
    // estranho no dia em que erra.
    expect(telefoneDaOs("994013297")).toEqual({ motivo: "telefone_incompleto" });
  });

  it("separa 'não tem telefone' de 'tem, e está pela metade'", () => {
    // São frases diferentes na tela: uma pede preencher, a outra pede o DDD.
    expect(telefoneDaOs("")).toEqual({ motivo: "sem_telefone" });
    expect(telefoneDaOs(null)).toEqual({ motivo: "sem_telefone" });
    expect(telefoneDaOs("   ")).toEqual({ motivo: "sem_telefone" });
  });

  it("não mexe em número que já tem DDI", () => {
    expect(telefoneDaOs("5587999136405")).toEqual({ numero: "5587999136405" });
  });
});

describe("os degraus, do mais específico para o menos", () => {
  it("1º: o ticket informado por quem chamou vence tudo", async () => {
    const destino = await ResolverDestinoDaOsService({
      serviceOrder: os({ ticketId: 111, contactId: 222 }),
      companyId: COMPANY,
      ticketId: 999
    });

    expect(destino.ticketId).toBe(999);
    expect(FindContactByNumber).not.toHaveBeenCalled();
  });

  it("2º: o atendimento de onde a O.S. nasceu", async () => {
    const destino = await ResolverDestinoDaOsService({
      serviceOrder: os({ ticketId: 111 }),
      companyId: COMPANY
    });

    expect(destino.ticketId).toBe(111);
    expect(Ticket.findOne).not.toHaveBeenCalled();
  });

  it("3º: o atendimento mais recente do contato já vinculado", async () => {
    mock(Ticket.findOne).mockResolvedValue({ id: 555 });

    const destino = await ResolverDestinoDaOsService({
      serviceOrder: os({ contactId: 222 }),
      companyId: COMPANY
    });

    expect(destino).toEqual({ ticketId: 555, contactId: 222 });
    expect(FindContactByNumber).not.toHaveBeenCalled();
  });

  it("4º: cai no telefone digitado quando os três primeiros são nulos", async () => {
    // É o caso de 27 das 30 O.S. da base: a do balcão nasce sem contato e sem
    // ticket, e o telefone é a única pista.
    mock(FindContactByNumber).mockResolvedValue({ id: 135263 });
    mock(Ticket.findOne).mockResolvedValue({ id: 66889 });

    const destino = await ResolverDestinoDaOsService({
      serviceOrder: os(),
      companyId: COMPANY
    });

    expect(FindContactByNumber).toHaveBeenCalledWith("5583999256734", COMPANY);
    expect(destino).toEqual({ ticketId: 66889, contactId: 135263 });
  });
});

describe("a busca do contato tolera o 9º dígito", () => {
  it("procura por FindContactByNumber, nunca por igualdade exata", async () => {
    // O contato do Rodrigo está gravado como 558387143679 e o telefone da O.S.
    // é 5583987143679. Busca exata criaria um SEGUNDO contato para a mesma
    // pessoa — o defeito que já custou 43 mesclagens à mão em 2026-07-17.
    mock(FindContactByNumber).mockResolvedValue({ id: 135263 });
    mock(Ticket.findOne).mockResolvedValue({ id: 66889 });

    await ResolverDestinoDaOsService({
      serviceOrder: os({ customerPhone: "83987143679" }),
      companyId: COMPANY,
      criarContato: true
    });

    expect(FindContactByNumber).toHaveBeenCalledWith("5583987143679", COMPANY);
    expect(CreateOrUpdateContactService).not.toHaveBeenCalled();
  });
});

describe("quem CRIA e quem só PROCURA", () => {
  it("o envio cria o CONTATO — mas não abre atendimento", async () => {
    /*
     * O ticket nasce em `pending`, na fila FixIA. Abri-lo aqui poria um card
     * para alguém que entrou na loja e nunca escreveu — e na maioria dos casos
     * para nada, porque sem template a mensagem não sai. Quem abre é
     * `abrirAtendimentoParaOs`, depois de o envio confirmar que tem por onde.
     */
    const destino = await ResolverDestinoDaOsService({
      serviceOrder: os(),
      companyId: COMPANY,
      criarContato: true
    });

    expect(CreateOrUpdateContactService).toHaveBeenCalledWith(
      expect.objectContaining({
        number: "5583999256734",
        name: "jackson",
        companyId: COMPANY,
        isGroup: false
      })
    );
    expect(FindOrCreateTicketService).not.toHaveBeenCalled();
    expect(destino).toEqual({ motivo: "sem_atendimento", contactId: 900 });
  });

  it("o aviso de status NÃO cria contato nem atendimento", async () => {
    // Criar cadastro por causa de uma troca de status é efeito que ninguém
    // pediu — e o aviso é texto livre, que a janela de 24h recusaria de
    // qualquer forma num contato que nunca escreveu.
    const destino = await ResolverDestinoDaOsService({
      serviceOrder: os(),
      companyId: COMPANY,
      criarContato: false
    });

    expect(CreateOrUpdateContactService).not.toHaveBeenCalled();
    expect(FindOrCreateTicketService).not.toHaveBeenCalled();
    expect(destino.motivo).toBe("sem_atendimento");
  });

  it("mas o aviso ALCANÇA o contato que já existe — 7 dos 13 na Leo Cell", async () => {
    mock(FindContactByNumber).mockResolvedValue({ id: 152436 });
    mock(Ticket.findOne).mockResolvedValue({ id: 75676 });

    const destino = await ResolverDestinoDaOsService({
      serviceOrder: os(),
      companyId: COMPANY,
      criarContato: false
    });

    expect(destino).toEqual({ ticketId: 75676, contactId: 152436 });
  });
});

describe("abrirAtendimentoParaOs", () => {
  it("abre o atendimento na conexão da empresa", async () => {
    mock(Contact.findOne).mockResolvedValue({ id: 900 });

    const ticketId = await abrirAtendimentoParaOs(900, COMPANY);

    expect(FindOrCreateTicketService).toHaveBeenCalledWith(
      { id: 900 },
      52,
      0,
      COMPANY
    );
    expect(ticketId).toBe(7000);
  });

  it("o contato é procurado DENTRO da empresa", async () => {
    // Um id solto abriria atendimento para o contato de outro cliente do CRM.
    mock(Contact.findOne).mockResolvedValue({ id: 900 });

    await abrirAtendimentoParaOs(900, COMPANY);

    expect(Contact.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 900, companyId: COMPANY } })
    );
  });

  it("sem conexão não abre nada", async () => {
    mock(Contact.findOne).mockResolvedValue({ id: 900 });
    mock(Whatsapp.findOne).mockResolvedValue(null);

    expect(await abrirAtendimentoParaOs(900, COMPANY)).toBeUndefined();
    expect(FindOrCreateTicketService).not.toHaveBeenCalled();
  });
});

describe("reabrirAtendimentoParaOs (Oficial TI 27/10)", () => {
  it("reabre pela conexão DO PRÓPRIO ticket, para ser ele o achado", async () => {
    mock(Contact.findOne).mockResolvedValue({ id: 900 });

    const id = await reabrirAtendimentoParaOs(
      { id: 143279, contactId: 900, whatsappId: 105 } as any,
      COMPANY
    );

    expect(FindOrCreateTicketService).toHaveBeenCalledWith(
      { id: 900 },
      105,
      0,
      COMPANY
    );
    expect(Whatsapp.findOne).not.toHaveBeenCalled();
    expect(id).toBe(7000);
  });

  it("contato fora da empresa: devolve o ticket como estava", async () => {
    mock(Contact.findOne).mockResolvedValue(null);

    const id = await reabrirAtendimentoParaOs(
      { id: 143279, contactId: 900, whatsappId: 105 } as any,
      COMPANY
    );

    expect(FindOrCreateTicketService).not.toHaveBeenCalled();
    expect(id).toBe(143279);
  });
});

describe("o atendimento existente é reaproveitado como está", () => {
  it("não passa pelo FindOrCreateTicketService, que reabriria em pending", async () => {
    // O resolvedor também serve ao aviso de status, que é só leitura. Quem
    // reabre o fechado é o ENVIO (`reabrirAtendimentoParaOs`, 28/10/2026).
    mock(FindContactByNumber).mockResolvedValue({ id: 900 });
    mock(Ticket.findOne).mockResolvedValue({ id: 4242 });

    const destino = await ResolverDestinoDaOsService({
      serviceOrder: os(),
      companyId: COMPANY,
      criarContato: true
    });

    expect(FindOrCreateTicketService).not.toHaveBeenCalled();
    expect(destino.ticketId).toBe(4242);
  });
});

describe("a conexão por onde falar", () => {
  it("prefere uma CONECTADA", async () => {
    await ResolverDestinoDaOsService({
      serviceOrder: os(),
      companyId: COMPANY,
      criarContato: true
    });

    expect(mock(Whatsapp.findOne).mock.calls[0][0]).toEqual(
      expect.objectContaining({
        where: { companyId: COMPANY, status: "CONNECTED" }
      })
    );
  });

  it("sem conexão nenhuma, o CONTATO ainda é criado", async () => {
    // O contato é o registro do cliente e não depende de haver WhatsApp
    // ligado. O que falta é por onde falar, e é isso que o motivo diz.
    mock(Whatsapp.findOne).mockResolvedValue(null);

    const destino = await ResolverDestinoDaOsService({
      serviceOrder: os(),
      companyId: COMPANY,
      criarContato: true
    });

    expect(destino).toEqual({ motivo: "sem_atendimento", contactId: 900 });
  });
});

describe("telefone que não dá para usar", () => {
  it("devolve o motivo sem tocar no banco", async () => {
    const destino = await ResolverDestinoDaOsService({
      serviceOrder: os({ customerPhone: "1234" }),
      companyId: COMPANY,
      criarContato: true
    });

    expect(destino.motivo).toBe("telefone_incompleto");
    expect(FindContactByNumber).not.toHaveBeenCalled();
    expect(CreateOrUpdateContactService).not.toHaveBeenCalled();
  });
});
