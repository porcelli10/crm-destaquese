// Models mockados por factory (não carrega o Sequelize real / sem banco).
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Pipeline", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
// Os quatro abaixo falam com o socket, e o socket puxa a configuração de JWT,
// que não existe no ambiente de teste. Sem os mocks a suíte nem CARREGA.
jest.mock("../../ContactServices/CreateOrUpdateContactService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../SetTicketKanbanColumnService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../SetTicketStageService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../SetTicketCustomFieldsService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../EmitTicketUpdate", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../KanbanAutomationServices/RunEnterAutomationsService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../PipelineServices/ResolverPipelineService", () => ({
  __esModule: true,
  pipelineDaConexao: jest.fn(),
  raiaDoFunil: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import CriarCardNoKanbanService from "../CriarCardNoKanbanService";
import Whatsapp from "../../../models/Whatsapp";
import Ticket from "../../../models/Ticket";
import Tag from "../../../models/Tag";
import Pipeline from "../../../models/Pipeline";
import CreateOrUpdateContactService from "../../ContactServices/CreateOrUpdateContactService";
import SetTicketKanbanColumnService from "../SetTicketKanbanColumnService";
import SetTicketStageService from "../SetTicketStageService";
import SetTicketCustomFieldsService from "../SetTicketCustomFieldsService";
import EmitTicketUpdate from "../EmitTicketUpdate";
import RunEnterAutomationsService from "../../KanbanAutomationServices/RunEnterAutomationsService";
import { pipelineDaConexao, raiaDoFunil } from "../../PipelineServices/ResolverPipelineService";

const m = (fn: unknown) => fn as jest.Mock;

const conexao = { id: 33, companyId: 21 };

const contatoNovo = (nome = "5592994013297") => ({
  id: 500,
  name: nome,
  number: "5592994013297",
  update: jest.fn()
});

const ticketNovo = () => ({
  id: 9001,
  uuid: "abc",
  pipelineId: null,
  update: jest.fn()
});

beforeEach(() => {
  jest.clearAllMocks();
  m(Whatsapp.findByPk).mockResolvedValue(conexao);
  m(Pipeline.findOne).mockResolvedValue(null);
  m(Tag.findOne).mockResolvedValue(null);
  m(Ticket.findOne).mockResolvedValue(null);
  m(Ticket.create).mockImplementation(async () => ticketNovo());
  m(CreateOrUpdateContactService).mockImplementation(async ({ name }) =>
    contatoNovo(name)
  );
  m(SetTicketKanbanColumnService).mockResolvedValue({ moved: true });
  m(SetTicketStageService).mockResolvedValue({ tagId: null, tagName: null, moved: true });
  m(pipelineDaConexao).mockResolvedValue(7);
  m(raiaDoFunil).mockResolvedValue({ pipelineId: 7, nome: "Em aberto" });
});

describe("CriarCardNoKanbanService", () => {
  it("cria contato e atendimento FECHADO, e põe na coluna pedida", async () => {
    m(Tag.findOne).mockResolvedValue({ id: 40, name: "Novo lead", pipelineId: 7 });

    const r = await CriarCardNoKanbanService({
      whatsappId: 33,
      number: "92 99401-3297",
      name: "Maria",
      column: "novo lead"
    });

    expect(m(CreateOrUpdateContactService).mock.calls[0][0]).toMatchObject({
      name: "Maria",
      number: "5592994013297",
      companyId: 21,
      whatsappId: 33,
      isGroup: false
    });
    expect(m(Ticket.create).mock.calls[0][0]).toMatchObject({
      contactId: 500,
      companyId: 21,
      whatsappId: 33,
      status: "closed"
    });
    expect(m(SetTicketKanbanColumnService).mock.calls[0][0]).toMatchObject({
      ticketId: 9001,
      tagId: 40,
      companyId: 21
    });
    expect(r.jaExistia).toBe(false);
    expect(r.column).toEqual({ id: 40, name: "Novo lead" });
    expect(r.pipelineId).toBe(7);
  });

  it("reaproveita o atendimento que já existe nesta conexão, sem tocar nele", async () => {
    const existente = { id: 77, uuid: "x", pipelineId: 7, status: "open", update: jest.fn() };
    m(Ticket.findOne).mockResolvedValue(existente);
    m(Tag.findOne).mockResolvedValue({ id: 40, name: "Novo lead", pipelineId: 7 });

    const r = await CriarCardNoKanbanService({
      whatsappId: 33,
      number: "5592994013297",
      column: "Novo lead"
    });

    expect(Ticket.create).not.toHaveBeenCalled();
    expect(existente.update).not.toHaveBeenCalled();
    expect(r.jaExistia).toBe(true);
    expect(r.ticket.id).toBe(77);
  });

  it("sem coluna, carimba o funil da CONEXÃO — senão o card fechado sem mensagem some do quadro", async () => {
    const t = ticketNovo();
    m(Ticket.create).mockResolvedValue(t);

    const r = await CriarCardNoKanbanService({
      whatsappId: 33,
      number: "5592994013297"
    });

    expect(pipelineDaConexao).toHaveBeenCalledWith(21, 33);
    expect(t.update).toHaveBeenCalledWith(
      { pipelineId: 7 },
      expect.objectContaining({ silent: true })
    );
    expect(SetTicketKanbanColumnService).not.toHaveBeenCalled();
    expect(EmitTicketUpdate).toHaveBeenCalledWith(9001, 21);
    expect(r.pipelineId).toBe(7);
  });

  it("com funil pedido por nome, a coluna é procurada DENTRO dele", async () => {
    m(Pipeline.findOne).mockResolvedValue({ id: 12, name: "Vendas" });
    m(Tag.findOne).mockResolvedValue({ id: 41, name: "Suporte", pipelineId: 12 });

    await CriarCardNoKanbanService({
      whatsappId: 33,
      number: "5592994013297",
      pipeline: "vendas",
      column: "Suporte"
    });

    expect(m(Tag.findOne).mock.calls[0][0].where).toMatchObject({
      companyId: 21,
      kanban: 1,
      pipelineId: 12
    });
  });

  it("funil pedido sem coluna vai para o ticket, no lugar do da conexão", async () => {
    m(Pipeline.findOne).mockResolvedValue({ id: 12, name: "Vendas" });
    const t = ticketNovo();
    m(Ticket.create).mockResolvedValue(t);

    await CriarCardNoKanbanService({
      whatsappId: 33,
      number: "5592994013297",
      pipelineId: 12
    });

    expect(pipelineDaConexao).not.toHaveBeenCalled();
    expect(t.update).toHaveBeenCalledWith(
      { pipelineId: 12 },
      expect.objectContaining({ silent: true })
    );
  });

  it("a automação da coluna só dispara quando o card MUDOU de coluna", async () => {
    m(Tag.findOne).mockResolvedValue({ id: 40, name: "Novo lead", pipelineId: 7 });
    m(SetTicketKanbanColumnService).mockResolvedValue({ moved: false });

    await CriarCardNoKanbanService({
      whatsappId: 33,
      number: "5592994013297",
      column: "Novo lead"
    });
    expect(RunEnterAutomationsService).not.toHaveBeenCalled();

    m(SetTicketKanbanColumnService).mockResolvedValue({ moved: true });
    await CriarCardNoKanbanService({
      whatsappId: 33,
      number: "5592994013297",
      column: "Novo lead"
    });
    expect(m(RunEnterAutomationsService).mock.calls[0][0]).toMatchObject({
      ticketId: 9001,
      tagId: 40,
      companyId: 21,
      event: "on_enter"
    });
  });

  it("o nome NÃO sobrescreve o de um contato que já tem nome de gente", async () => {
    const c = contatoNovo("Carlos (atacado)");
    m(CreateOrUpdateContactService).mockResolvedValue(c);

    await CriarCardNoKanbanService({
      whatsappId: 33,
      number: "5592994013297",
      name: "Carlos Silva"
    });

    expect(c.update).not.toHaveBeenCalled();
  });

  it("o nome ENTRA no contato que tem o próprio número no lugar do nome", async () => {
    const c = contatoNovo("559294013297"); // grafia sem o 9 — variante do mesmo número
    m(CreateOrUpdateContactService).mockResolvedValue(c);

    await CriarCardNoKanbanService({
      whatsappId: 33,
      number: "5592994013297",
      name: "Carlos Silva"
    });

    expect(c.update).toHaveBeenCalledWith({ name: "Carlos Silva" });
  });

  it("valor e campos personalizados vão para o card; o valor não passa pelo fechamento por valor", async () => {
    const t = ticketNovo();
    m(Ticket.create).mockResolvedValue(t);

    await CriarCardNoKanbanService({
      whatsappId: 33,
      number: "5592994013297",
      value: "1500.50",
      fields: { Origem: "Site" }
    });

    expect(t.update).toHaveBeenCalledWith(
      expect.objectContaining({ value: 1500.5 }),
      expect.objectContaining({ silent: true })
    );
    expect(m(SetTicketCustomFieldsService).mock.calls[0][0]).toMatchObject({
      whatsappId: 33,
      ticketId: 9001,
      fields: { Origem: "Site" }
    });
    // quem avisa a tela é o serviço de campos; não emite duas vezes
    expect(EmitTicketUpdate).not.toHaveBeenCalled();
  });

  it("recusa número sem DDD, grupo, valor inválido, coluna e funil inexistentes", async () => {
    const erro = async (p: any) => {
      const e = await CriarCardNoKanbanService({ whatsappId: 33, ...p }).catch(x => x);
      return e;
    };

    expect((await erro({ number: "994013297" })).statusCode).toBe(400);
    expect((await erro({ number: "5511999999999-1600000000" })).statusCode).toBe(400);
    expect((await erro({ number: "5511999999999@g.us" })).statusCode).toBe(400);
    expect((await erro({ number: "5592994013297", value: "abc" })).statusCode).toBe(400);
    expect((await erro({ number: "5592994013297", column: "Nada" })).statusCode).toBe(404);
    expect((await erro({ number: "5592994013297", pipeline: "Nada" })).statusCode).toBe(404);
    expect(CreateOrUpdateContactService).not.toHaveBeenCalled();
    expect(Ticket.create).not.toHaveBeenCalled();
  });

  it("número com hífen digitado ('99401-3297') NÃO é lido como grupo", async () => {
    await CriarCardNoKanbanService({
      whatsappId: 33,
      number: "(92) 99401-3297"
    });
    expect(m(CreateOrUpdateContactService).mock.calls[0][0].number).toBe("5592994013297");
  });

  it("coluna de outro funil que não o pedido é recusada", async () => {
    m(Pipeline.findOne).mockResolvedValue({ id: 12, name: "Vendas" });
    m(Tag.findOne).mockResolvedValue({ id: 41, name: "Suporte", pipelineId: 3 });

    const e = await CriarCardNoKanbanService({
      whatsappId: 33,
      number: "5592994013297",
      pipelineId: 12,
      tagId: 41
    }).catch(x => x);

    expect(e.statusCode).toBe(400);
    expect(Ticket.create).not.toHaveBeenCalled();
  });

  describe("a raia padrão \"Em aberto\" não é etiqueta", () => {
    it("card NOVO com column=\"Em aberto\" nasce sem coluna, no funil, sem procurar Tag", async () => {
      const t = ticketNovo();
      m(Ticket.create).mockResolvedValue(t);

      const r = await CriarCardNoKanbanService({
        whatsappId: 33,
        number: "5592994013297",
        column: "Em aberto"
      });

      expect(Tag.findOne).not.toHaveBeenCalled();
      expect(SetTicketKanbanColumnService).not.toHaveBeenCalled();
      expect(SetTicketStageService).not.toHaveBeenCalled();
      expect(t.update).toHaveBeenCalledWith({ pipelineId: 7 }, expect.objectContaining({ silent: true }));
      expect(r.column).toBeNull();
      expect(r.pipelineId).toBe(7);
    });

    it("card que JÁ estava numa coluna SAI dela pela implementação única de sair do funil", async () => {
      const existente = { id: 77, uuid: "x", pipelineId: 7, update: jest.fn() };
      m(Ticket.findOne).mockResolvedValue(existente);

      const r = await CriarCardNoKanbanService({
        whatsappId: 33,
        number: "5592994013297",
        column: "EM ABERTO"
      });

      expect(m(SetTicketStageService).mock.calls[0][0]).toEqual({
        ticketId: 77,
        tagId: null,
        companyId: 21,
        via: "api"
      });
      expect(EmitTicketUpdate).not.toHaveBeenCalled(); // o SetTicketStageService já avisou
      expect(r.jaExistia).toBe(true);
      expect(r.column).toBeNull();
    });

    it("aceita as grafias dos três idiomas e sem acento; tagId continua exigindo etiqueta real", async () => {
      for (const nome of ["em aberto", "Aberto", "Open", "Abierto", " Em Aberto "]) {
        m(Tag.findOne).mockClear();
        await CriarCardNoKanbanService({ whatsappId: 33, number: "5592994013297", column: nome });
        expect(Tag.findOne).not.toHaveBeenCalled();
      }
      m(Tag.findOne).mockResolvedValue(null);
      const e = await CriarCardNoKanbanService({ whatsappId: 33, number: "5592994013297", tagId: 0 as any, column: "Fechado" }).catch(x => x);
      expect(e.statusCode).toBe(404);
    });
  });

  describe("automações da raia Em aberto", () => {
    it("card NOVO sem coluna dispara o on_enter da RAIA do funil, com o nome dela", async () => {
      const t = ticketNovo();
      m(Ticket.create).mockResolvedValue(t);
      m(raiaDoFunil).mockResolvedValue({ pipelineId: 7, nome: "Leads novos" });

      await CriarCardNoKanbanService({ whatsappId: 33, number: "5592994013297" });

      expect(m(RunEnterAutomationsService).mock.calls[0][0]).toEqual({
        ticketId: 9001,
        tagId: null,
        pipelineId: 7,
        nomeDaRaia: "Leads novos",
        companyId: 21,
        event: "on_enter"
      });
    });

    it("card que JÁ existia e ficou sem coluna NÃO dispara daqui (o SetTicketStageService já disparou)", async () => {
      m(Ticket.findOne).mockResolvedValue({ id: 77, uuid: "x", pipelineId: 7, update: jest.fn() });
      await CriarCardNoKanbanService({ whatsappId: 33, number: "5592994013297", column: "Em aberto" });
      expect(RunEnterAutomationsService).not.toHaveBeenCalled();
    });
  });
});
