import { Op } from "sequelize";

// Models mockados por factory (não carrega o Sequelize real / sem banco).
// O serviço da O.S. ao agendar (importado pela troca de coluna) arrasta
// config/auth, que LANÇA sem JWT_SECRET — sem o mock a suíte nem carrega.
jest.mock("../../MetaAdsServices/SendTicketLeadConversionService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../ServiceOrderServices/CriarOsAoAgendarService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue(null)
}));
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
  default: { findOne: jest.fn(), create: jest.fn(), update: jest.fn() }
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
jest.mock("../EnviarParaSuporteService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ tag: { id: 7, name: "Suporte", kanban: 0 }, entrou: true }))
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
// Idem: o Google Ads puxa o axios (ESM), que o jest 27 não transforma.
jest.mock("../../GoogleAdsServices/SendTicketGoogleConversionService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../AgenteTravadoPelaColunaService", () => ({
  __esModule: true,
  retomarAgenteAoSairDaColuna: jest.fn()
}));
jest.mock("../../KanbanAutomationServices/RunEnterAutomationsService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../PipelineServices/ResolverPipelineService", () => ({
  __esModule: true,
  pipelineDaConexao: jest.fn()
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
import { pipelineDaConexao } from "../../PipelineServices/ResolverPipelineService";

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
    expect(mock(SetTicketStageService).mock.calls[0][0]).toEqual({ ticketId: 123, tagId: null, companyId: 10, via: "api" });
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

// "Agendado" existe no funil Principal (tag 229, funil 6) E no funil Roleta
// (o exemplo real era "Suporte", que desde 2026-10-17 não é mais coluna)
// (tag 258, funil 23) — cliente principal, 16/09/2026. O findOne cego pegava a
// 258 e o card mudava de funil: sumia do quadro Principal.
describe("MoveKanbanCardService — coluna com o MESMO nome em mais de um funil", () => {
  const PRINCIPAL = { id: 229, companyId: 10, name: "Agendado", pipelineId: 6 };
  const ROLETA = { id: 258, companyId: 10, name: "Agendado", pipelineId: 23 };

  beforeEach(() => {
    jest.resetAllMocks();
    mock(Whatsapp.findByPk).mockResolvedValue({ id: 36, companyId: 10 });
    mock(Contact.findAll).mockResolvedValue([{ id: 99, number: CALLED_WITH, companyId: 10 }]);
    // ordem por id ASC, como o serviço pede
    mock(Tag.findAll).mockResolvedValue([PRINCIPAL, ROLETA]);
    mock(TicketTag.findOne).mockResolvedValue(null);
    mock(TicketTag.create).mockResolvedValue({});
    mock(Ticket.update).mockResolvedValue([1]);
  });

  it("prefere a coluna do funil em que o card JÁ está", async () => {
    mock(Ticket.findOne).mockResolvedValue({ id: 1, contactId: 99, companyId: 10, pipelineId: 23 });
    const res = await MoveKanbanCardService({ whatsappId: 36, number: CALLED_WITH, column: "Agendado" });
    expect(res.column.id).toBe(258);
    expect(pipelineDaConexao).not.toHaveBeenCalled();
  });

  it("card sem funil: usa o funil da conexão que chamou", async () => {
    mock(Ticket.findOne).mockResolvedValue({ id: 1, contactId: 99, companyId: 10, pipelineId: null });
    mock(pipelineDaConexao).mockResolvedValue(6);
    const res = await MoveKanbanCardService({ whatsappId: 36, number: CALLED_WITH, column: "agendado" });
    expect(res.column.id).toBe(229);
    expect(TicketTag.create).toHaveBeenCalledWith(expect.objectContaining({ ticketId: 1, tagId: 229 }));
  });

  it("sem funil em lugar nenhum: fica com a mais antiga (id menor)", async () => {
    mock(Ticket.findOne).mockResolvedValue({ id: 1, contactId: 99, companyId: 10, pipelineId: null });
    mock(pipelineDaConexao).mockResolvedValue(null);
    const res = await MoveKanbanCardService({ whatsappId: 36, number: CALLED_WITH, column: "Agendado" });
    expect(res.column.id).toBe(229);
  });

  it("nome único: não consulta o funil da conexão", async () => {
    mock(Tag.findAll).mockResolvedValue([PRINCIPAL]);
    mock(Ticket.findOne).mockResolvedValue({ id: 1, contactId: 99, companyId: 10, pipelineId: 23 });
    const res = await MoveKanbanCardService({ whatsappId: 36, number: CALLED_WITH, column: "Agendado" });
    expect(res.column.id).toBe(229);
    expect(pipelineDaConexao).not.toHaveBeenCalled();
  });
});

/*
 * "Suporte" não é coluna desde 2026-10-17: a API `column:"Suporte"` (é o que
 * os 91 clientes do agente mandam) vai pelo `EnviarParaSuporteService`, sem
 * procurar coluna e sem o fallback "qualquer tag com esse nome".
 */
describe("MoveKanbanCardService — column \"Suporte\" vai pela etiqueta", () => {
  const CALLED_WITH = "5511999990000";
  beforeEach(() => {
    // Os describes de cima usam resetAllMocks, que apaga a implementação do
    // factory: devolve a resposta aqui.
    jest.resetAllMocks();
    mock(require("../EnviarParaSuporteService").default).mockResolvedValue({
      tag: { id: 7, name: "Suporte", kanban: 0 },
      entrou: true
    });
    mock(Whatsapp.findByPk).mockResolvedValue({ id: 36, companyId: 10 });
    mock(Contact.findAll).mockResolvedValue([{ id: 99, number: CALLED_WITH, companyId: 10 }]);
    mock(Ticket.findOne).mockResolvedValue({ id: 1, contactId: 99, companyId: 10, pipelineId: null });
  });

  it.each(["Suporte", "suporte", " SUPORTE "])("%s → EnviarParaSuporteService", async nome => {
    const EnviarParaSuporteService = require("../EnviarParaSuporteService").default;
    const res = await MoveKanbanCardService({ whatsappId: 36, number: CALLED_WITH, column: nome });
    expect(EnviarParaSuporteService).toHaveBeenCalledWith(
      expect.objectContaining({ ticketId: 1, companyId: 10 })
    );
    expect(Tag.findAll).not.toHaveBeenCalled();
    expect(res.column.id).toBe(7);
  });
});
