// O serviço da O.S. ao agendar arrasta config/auth pelo import, que LANÇA sem
// JWT_SECRET — sem o mock a suíte nem carrega. Mesma razão dos outros mocks.
jest.mock("../../MetaAdsServices/SendTicketLeadConversionService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../ServiceOrderServices/CriarOsAoAgendarService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue(null)
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), update: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn(), destroy: jest.fn() }
}));
// Todos falam com o socket, e o socket puxa a configuracao de JWT, que nao
// existe no ambiente de teste.
jest.mock("../EmitTicketUpdate", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../NotificarSuporteService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../UpdateTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketEventServices/RegistrarEventoDoTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../MetaAdsServices/SendTicketConversionService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../GoogleAdsServices/SendTicketGoogleConversionService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import SetTicketKanbanColumnService from "../SetTicketKanbanColumnService";
import UpdateTicketService from "../UpdateTicketService";
import NotificarSuporteService from "../NotificarSuporteService";
import Ticket from "../../../models/Ticket";
import Tag from "../../../models/Tag";
import TicketTag from "../../../models/TicketTag";

const mock = (fn: any) => fn as jest.Mock;

const COL_SUPORTE = 7;
const COL_OUTRA = 9;

/** As colunas do quadro da empresa. */
const colunas = () => [
  { id: COL_SUPORTE, name: "Suporte", pipelineId: 1 },
  { id: COL_OUTRA, name: "Agendado", pipelineId: 1 }
];

const prepara = (statusDoTicket: string) => {
  mock(Tag.findAll).mockResolvedValue(colunas());
  mock(TicketTag.findOne).mockResolvedValue(null);
  mock(TicketTag.create).mockResolvedValue({});
  mock(TicketTag.destroy).mockResolvedValue(1);
  mock(Ticket.update).mockResolvedValue([1]);
  mock(Ticket.findOne).mockResolvedValue({
    id: 50976,
    status: statusDoTicket,
    companyId: 21,
    update: jest.fn()
  });
};

beforeEach(() => jest.clearAllMocks());

describe("entrar na coluna Suporte devolve o atendimento para a fila", () => {
  it("ticket ABERTO volta para pending, sem dono", async () => {
    /*
     * Era o buraco: arrastar um atendimento ja aceito para Suporte so pintava a
     * coluna. O ticket continuava `open` e portanto na aba Equipe — nunca na
     * aba Suporte, que e `pending` COM a etiqueta.
     */
    prepara("open");

    await SetTicketKanbanColumnService({
      ticketId: 50976,
      tagId: COL_SUPORTE,
      companyId: 21,
      actionUserId: 52
    });

    expect(mock(UpdateTicketService)).toHaveBeenCalledTimes(1);
    const arg = mock(UpdateTicketService).mock.calls[0][0];
    expect(arg.ticketData).toEqual({ status: "pending", userId: null });
  });

  it("manda paraFilaDeSuporte — e e ele que preserva a etiqueta e a IA pausada", async () => {
    /*
     * Sem esta bandeira, o ramo `open -> pending` do UpdateTicketService faz as
     * DUAS coisas que aqui sao o oposto do pedido: remove a etiqueta de Suporte
     * (o card sumiria da aba que se pediu) e despacha `ticket.returned`, que
     * RETOMA o agente de IA por cima de uma fila humana.
     */
    prepara("open");

    await SetTicketKanbanColumnService({
      ticketId: 50976,
      tagId: COL_SUPORTE,
      companyId: 21,
      actionUserId: 52
    });

    expect(mock(UpdateTicketService).mock.calls[0][0].paraFilaDeSuporte).toBe(
      true
    );
  });

  it("actionUserId vai como STRING", async () => {
    // Aqui e `number | null`, la e `string | null`. O build do backend engole
    // erro de tipo (`yarn build || true`), entao um descasamento passaria batido
    // ate o card nao voltar para a fila em producao.
    prepara("open");

    await SetTicketKanbanColumnService({
      ticketId: 50976,
      tagId: COL_SUPORTE,
      companyId: 21,
      actionUserId: 52
    });

    expect(mock(UpdateTicketService).mock.calls[0][0].actionUserId).toBe("52");
  });

  it("ticket que JA esta pending nao e tocado", async () => {
    // O caso normal: a IA mandando para o suporte. Nao ha o que devolver.
    prepara("pending");

    await SetTicketKanbanColumnService({
      ticketId: 50976,
      tagId: COL_SUPORTE,
      companyId: 21
    });

    expect(mock(UpdateTicketService)).not.toHaveBeenCalled();
  });

  it("ticket FECHADO nao e ressuscitado por um arrastar de card", async () => {
    prepara("closed");

    await SetTicketKanbanColumnService({
      ticketId: 50976,
      tagId: COL_SUPORTE,
      companyId: 21
    });

    expect(mock(UpdateTicketService)).not.toHaveBeenCalled();
  });

  it("outra coluna NAO devolve para a fila", async () => {
    // So Suporte e fila de handoff. "Agendado" e etapa do funil: devolver ali
    // tiraria o atendimento de quem esta tratando.
    prepara("open");

    await SetTicketKanbanColumnService({
      ticketId: 50976,
      tagId: COL_OUTRA,
      companyId: 21
    });

    expect(mock(UpdateTicketService)).not.toHaveBeenCalled();
    expect(mock(NotificarSuporteService)).not.toHaveBeenCalled();
  });

  it("falhar ao devolver NAO desfaz a troca de coluna", async () => {
    /*
     * A coluna ja foi trocada quando isto roda. Deixar a excecao subir faria o
     * card voltar visualmente para a coluna antiga na tela, escondendo que a
     * etiqueta ja esta no banco.
     */
    prepara("open");
    mock(UpdateTicketService).mockRejectedValue(new Error("socket fora"));

    await expect(
      SetTicketKanbanColumnService({
        ticketId: 50976,
        tagId: COL_SUPORTE,
        companyId: 21
      })
    ).resolves.toEqual({ moved: true });
  });
});
