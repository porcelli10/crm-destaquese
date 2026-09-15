import { Op } from "sequelize";

// Models mockados por factory (não carrega o Sequelize real / sem banco).
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), findOne: jest.fn(), create: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findAll: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn(), destroy: jest.fn() }
}));
jest.mock("../EmitTicketUpdate", () => ({ __esModule: true, default: jest.fn() }));
// Mesmo motivo do EmitTicketUpdate acima: ele fala com o socket, e o socket
// puxa a configuracao de JWT, que nao existe no ambiente de teste.
// O SetTicketKanbanColumnService passou a importar o UpdateTicketService (é ele
// que devolve o atendimento para a fila ao entrar na coluna Suporte), e o
// UpdateTicketService puxa `config/auth`, que LANÇA sem JWT_SECRET. Sem este
// mock a suíte nem CARREGA — não é um teste que falha, é o arquivo que não abre.
jest.mock("../UpdateTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
// O caminho da raia padrão ("Em aberto") passa pelo SetTicketStageService,
// que também puxa config/auth — mesmo motivo do mock acima.
jest.mock("../SetTicketStageService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../NotificarSuporteService", () => ({
  __esModule: true,
  default: jest.fn()
}));
// Pelo mesmo motivo do EmitTicketUpdate acima: o registrador da linha do tempo
// fala com o socket, e o socket puxa a configuração de JWT — que não existe no
// ambiente de teste.
jest.mock("../../TicketEventServices/RegistrarEventoDoTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../MetaAdsServices/SendTicketConversionService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../KanbanAutomationServices/RunEnterAutomationsService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import MoveKanbanCardService from "../MoveKanbanCardService";
import Whatsapp from "../../../models/Whatsapp";
import Contact from "../../../models/Contact";
import Ticket from "../../../models/Ticket";
import Tag from "../../../models/Tag";
import TicketTag from "../../../models/TicketTag";
import SetTicketStageService from "../SetTicketStageService";
import RunEnterAutomationsService from "../../KanbanAutomationServices/RunEnterAutomationsService";

const mock = (fn: any) => fn as jest.Mock;

// O contato foi salvo com o número do jid do WhatsApp: DDD 92 SEM o 9º dígito.
const STORED_NUMBER = "559295159827"; // 12 dígitos
// A API externa manda o número normalizado COM o 9º dígito.
const CALLED_WITH = "5592995159827"; // 13 dígitos

describe("MoveKanbanCardService — tolerância ao 9º dígito", () => {
  beforeEach(() => {
    // reset completo (limpa implementações, não só chamadas) para não vazar
    // mockResolvedValue entre os testes.
    jest.resetAllMocks();
    mock(Whatsapp.findByPk).mockResolvedValue({ id: 1, companyId: 10 });
    mock(Tag.findOne).mockResolvedValue({ id: 5, companyId: 10, name: "Ganho" });
    mock(Tag.findAll).mockResolvedValue([{ id: 5 }]);
    mock(TicketTag.findOne).mockResolvedValue(null);
    mock(TicketTag.create).mockResolvedValue({ ticketId: 123, tagId: 5 });
  });

  it("acha o contato salvo SEM o 9 quando o move chega COM o 9 e move o card", async () => {
    // findAll do FindContactByNumber devolve o contato armazenado (sem o 9)
    mock(Contact.findAll).mockResolvedValue([
      { id: 99, number: STORED_NUMBER, companyId: 10 }
    ]);
    mock(Ticket.findOne).mockResolvedValue({ id: 123, contactId: 99, companyId: 10 });

    const res = await MoveKanbanCardService({
      whatsappId: 1,
      number: CALLED_WITH,
      tagId: 5
    });

    // Achou o ticket e moveu para a coluna de destino.
    expect(res.ticket.id).toBe(123);
    expect(TicketTag.create).toHaveBeenCalledWith(
      expect.objectContaining({ ticketId: 123, tagId: 5 })
    );

    // A busca considerou AS DUAS variantes (com e sem o 9º dígito).
    const where = mock(Contact.findAll).mock.calls[0][0].where;
    expect(where.number[Op.in]).toEqual(
      expect.arrayContaining([CALLED_WITH, STORED_NUMBER])
    );
  });

  it("não cria contato nem ticket: se não achar, lança 404", async () => {
    mock(Contact.findAll).mockResolvedValue([]);

    let error: any = null;
    try {
      await MoveKanbanCardService({ whatsappId: 1, number: CALLED_WITH, tagId: 5 });
    } catch (e) {
      error = e;
    }

    expect(error).toBeTruthy();
    expect(error.message).toBe("Contato não encontrado");
    // Move NÃO cria contato/ticket — só busca.
    expect(Contact.create).not.toHaveBeenCalled();
    expect(Ticket.create).not.toHaveBeenCalled();
    expect(TicketTag.create).not.toHaveBeenCalled();
  });
});

describe("MoveKanbanCardService — \"Em aberto\" é a raia padrão, não etiqueta", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mock(Whatsapp.findByPk).mockResolvedValue({ id: 1, companyId: 10 });
    mock(Contact.findAll).mockResolvedValue([{ id: 99, number: STORED_NUMBER, companyId: 10 }]);
    mock(Ticket.findOne).mockResolvedValue({ id: 123, contactId: 99, companyId: 10 });
    mock(SetTicketStageService).mockResolvedValue({ tagId: null, tagName: null, moved: true });
  });

  it("column=\"Em aberto\" tira o card do funil pelo SetTicketStageService, sem procurar Tag", async () => {
    const res = await MoveKanbanCardService({ whatsappId: 1, number: CALLED_WITH, column: "Em aberto" });

    expect(Tag.findOne).not.toHaveBeenCalled();
    expect(mock(SetTicketStageService).mock.calls[0][0]).toEqual({ ticketId: 123, tagId: null, companyId: 10 });
    expect(TicketTag.create).not.toHaveBeenCalled();
    expect(RunEnterAutomationsService).not.toHaveBeenCalled();
    expect(res.column).toBeNull();
    expect(res.ticket.id).toBe(123);
  });

  it("aceita as grafias sem acento e dos outros idiomas", async () => {
    for (const nome of ["em aberto", "EM ABERTO", "Aberto", "Open", "Abierto"]) {
      mock(Tag.findOne).mockClear();
      await MoveKanbanCardService({ whatsappId: 1, ticketId: 123, column: nome });
      expect(Tag.findOne).not.toHaveBeenCalled();
    }
  });

  it("tagId continua exigindo etiqueta real — não há id para a raia", async () => {
    mock(Tag.findOne).mockResolvedValue(null);
    const e = await MoveKanbanCardService({ whatsappId: 1, ticketId: 123, tagId: 999, column: "Em aberto" }).catch(x => x);
    expect(e.message).toBe("Coluna de destino não encontrada");
    expect(SetTicketStageService).not.toHaveBeenCalled();
  });
});
