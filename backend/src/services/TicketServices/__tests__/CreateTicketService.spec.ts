/*
 * O botão "Novo" da lista de atendimentos.
 *
 * A regra que estes testes protegem: contato que JÁ TEM atendimento em aberto
 * não gera um segundo nem uma recusa — devolve o que existe, para a tela abrir
 * a conversa. E, sobretudo, **sem tocar em nada** no atendimento encontrado.
 */
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: {
    findOne: jest.fn(async () => null),
    findOrCreate: jest.fn(async () => [{ id: 500 }]),
    update: jest.fn(),
    findByPk: jest.fn(async () => ({ id: 500, uuid: "uuid-500" }))
  }
}));
jest.mock("../../ContactServices/ShowContactService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ isGroup: false }))
}));
jest.mock("../../../helpers/GetDefaultWhatsAppByUser", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ id: 33 }))
}));
jest.mock("../../../helpers/GetDefaultWhatsApp", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ id: 33 }))
}));
jest.mock("../../WhatsappService/ShowWhatsAppService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ id: 34 }))
}));
jest.mock("../../../libs/socket", () => {
  const cadeia: any = { to: () => cadeia, emit: () => cadeia };
  return { getIO: () => cadeia };
});

import CreateTicketService from "../CreateTicketService";
import Ticket from "../../../models/Ticket";

const mock = (fn: any) => fn as jest.Mock;

const pedido = (extra: any = {}) => ({
  contactId: 7,
  status: "open",
  userId: 9,
  companyId: 21,
  ...extra
});

const ticketEmAberto = () => ({
  id: 42,
  uuid: "uuid-42",
  status: "pending",
  userId: 54,
  setDataValue: jest.fn()
});

describe("CreateTicketService", () => {
  beforeEach(() => {
    mock(Ticket.findOne).mockResolvedValue(null);
    mock(Ticket.findOrCreate).mockResolvedValue([{ id: 500 }]);
    mock(Ticket.findByPk).mockResolvedValue({ id: 500, uuid: "uuid-500" });
  });

  it("devolve o atendimento que já está aberto, em vez de recusar", async () => {
    const existente = ticketEmAberto();
    mock(Ticket.findOne).mockResolvedValue(existente);

    const ticket = await CreateTicketService(pedido() as any);

    expect(ticket).toBe(existente);
    expect(Ticket.findOrCreate).not.toHaveBeenCalled();
  });

  /*
   * O atendimento encontrado pode ser de OUTRA pessoa. Reatribuí-lo aqui
   * roubaria a conversa dela por causa de um clique em Novo.
   */
  it("não toca em status nem em dono do atendimento encontrado", async () => {
    mock(Ticket.findOne).mockResolvedValue(ticketEmAberto());

    await CreateTicketService(pedido() as any);

    expect(Ticket.update).not.toHaveBeenCalled();
  });

  it("marca `jaExistia`, para a tela dizer que abriu em vez de criar", async () => {
    const existente = ticketEmAberto();
    mock(Ticket.findOne).mockResolvedValue(existente);

    await CreateTicketService(pedido() as any);

    expect(existente.setDataValue).toHaveBeenCalledWith("jaExistia", true);
  });

  it("procura em QUALQUER conexão quando nenhuma foi escolhida", async () => {
    await CreateTicketService(pedido() as any);

    const where = mock(Ticket.findOne).mock.calls[0][0].where;
    expect(where).toMatchObject({ contactId: 7, companyId: 21 });
    expect(where.whatsappId).toBeUndefined();
  });

  /*
   * Com conexão escolhida a busca é só naquela: numa empresa de dois números
   * (Varejo e Atacado) a mesma pessoa conversa nos dois, e um atendimento no
   * Atacado não pode impedir de abrir um no Varejo.
   */
  it("procura só na conexão escolhida quando há uma", async () => {
    await CreateTicketService(pedido({ whatsappId: "34" }) as any);

    expect(mock(Ticket.findOne).mock.calls[0][0].where).toMatchObject({
      whatsappId: "34"
    });
  });

  it("sem atendimento em aberto, cria normalmente", async () => {
    const ticket = await CreateTicketService(pedido() as any);

    expect(Ticket.findOrCreate).toHaveBeenCalled();
    expect(Ticket.update).toHaveBeenCalled();
    expect(ticket).toMatchObject({ id: 500, uuid: "uuid-500" });
  });

  /*
   * O `queueId` continua no contrato do serviço (a API externa e outras telas
   * ainda podem mandar), mas o modal parou de enviar — nesta operação as filas
   * não são usadas: 2.209 de 2.209 atendimentos em aberto estão sem fila.
   */
  it("cria sem fila quando o modal não manda nenhuma", async () => {
    await CreateTicketService(pedido() as any);

    expect(mock(Ticket.update).mock.calls[0][0].queueId).toBeUndefined();
  });
});
