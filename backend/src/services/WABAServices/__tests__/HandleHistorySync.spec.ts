jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findAll: jest.fn(), count: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn() }
}));
jest.mock("../../ContactServices/CreateOrUpdateContactService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../GravarMensagemDoHistorico", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../libs/socket", () => ({
  getIO: jest.fn(() => ({ to: jest.fn(() => ({ emit: jest.fn() })) }))
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));
jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));

import HandleHistorySync, {
  HandleSmbAppStateSync
} from "../HandleHistorySync";
import Whatsapp from "../../../models/Whatsapp";
import Ticket from "../../../models/Ticket";
import CreateOrUpdateContactService from "../../ContactServices/CreateOrUpdateContactService";
import GravarMensagemDoHistorico from "../GravarMensagemDoHistorico";

const mock = (fn: any) => fn as jest.Mock;

const PHONE_ID = "101121539558259";
const EMPRESA = 16;

const conexao = () => ({
  id: 25,
  companyId: EMPRESA,
  officialPhoneNumberId: PHONE_ID,
  historySyncStatus: "pedido",
  update: jest.fn()
});

const payload = (mensagens: any[] = [{ id: "wamid.1", timestamp: "1739230955" }]) => ({
  messaging_product: "whatsapp",
  metadata: { display_phone_number: "5511999990000", phone_number_id: PHONE_ID },
  history: [
    {
      metadata: { phase: 0, chunk_order: 1, progress: 55 },
      threads: [{ id: "5511888887777", messages: mensagens }]
    }
  ]
});

let wpp: any;

beforeEach(() => {
  jest.clearAllMocks();
  wpp = conexao();
  mock(Whatsapp.findOne).mockResolvedValue(wpp);
  mock(Whatsapp.findAll).mockResolvedValue([{ id: 25 }]);
  mock(Whatsapp.count).mockResolvedValue(1);
  mock(Ticket.findOne).mockResolvedValue(null);
  mock(Ticket.create).mockResolvedValue({ id: 900 });
  mock(CreateOrUpdateContactService).mockResolvedValue({ id: 12 });
  mock(GravarMensagemDoHistorico).mockResolvedValue(true);
});

describe("de quem é este histórico", () => {
  it("phone_number_id desconhecido não grava NADA", async () => {
    /*
     * Sem fallback de "a única conexão oficial", que o webhook de mensagens
     * tem: aqui, cair na conexão errada gravaria seis meses de conversa de uma
     * empresa dentro de outra, calado.
     */
    mock(Whatsapp.findOne).mockResolvedValue(null);

    await HandleHistorySync(payload());

    expect(mock(GravarMensagemDoHistorico)).not.toHaveBeenCalled();
    expect(mock(Ticket.create)).not.toHaveBeenCalled();
  });

  it("payload sem metadata é ignorado", async () => {
    await HandleHistorySync({ history: [] });

    expect(mock(GravarMensagemDoHistorico)).not.toHaveBeenCalled();
  });
});

describe("o cliente recusou compartilhar", () => {
  it("erro 2593109 marca recusado e não grava nada", async () => {
    await HandleHistorySync({
      metadata: { phone_number_id: PHONE_ID },
      errors: [{ code: 2593109, title: "History sync is turned off" }]
    });

    expect(wpp.update).toHaveBeenCalledWith({
      historySyncStatus: "recusado_pelo_cliente"
    });
    expect(mock(GravarMensagemDoHistorico)).not.toHaveBeenCalled();
  });
});

describe("em que atendimento a conversa entra", () => {
  it("ticket que já existe é reaproveitado SEM mudar status", async () => {
    /*
     * O FindOrCreateTicketService reabre em "pending" todo ticket fechado que
     * recebe mensagem. Usá-lo aqui despejaria centenas de conversas antigas na
     * aba Aguardando dos atendentes.
     */
    const existente = { id: 70, status: "closed", update: jest.fn() };
    mock(Ticket.findOne).mockResolvedValue(existente);

    await HandleHistorySync(payload());

    expect(mock(Ticket.create)).not.toHaveBeenCalled();
    expect(existente.update).not.toHaveBeenCalled();
    expect(mock(GravarMensagemDoHistorico).mock.calls[0][0].ticket).toBe(
      existente
    );
  });

  it("ticket novo nasce FECHADO, marcado como importado e sem pendência", async () => {
    await HandleHistorySync(payload());

    const criado = mock(Ticket.create).mock.calls[0][0];
    expect(criado.status).toBe("closed");
    expect(criado.importedHistory).toBe(true);
    expect(criado.unreadMessages).toBe(0);
    expect(criado.companyId).toBe(EMPRESA);
  });

  it("o ticket nasce com a data da conversa, não com a de hoje", async () => {
    await HandleHistorySync(
      payload([
        { id: "wamid.2", timestamp: "1739230955" },
        { id: "wamid.1", timestamp: "1739200000" }
      ])
    );

    // A menor das duas, mesmo vindo fora de ordem no payload.
    expect(mock(Ticket.create).mock.calls[0][0].createdAt).toEqual(
      new Date(1739200000 * 1000)
    );
  });
});

describe("conexão recriada não pode partir a conversa em duas", () => {
  /*
   * Toda reconexão da Coexistência (offboard + Embedded Signup novo) nasce com
   * id novo. Procurando só pelo id de hoje, o atendimento real do contato fica
   * invisível e o import cria um SEGUNDO ticket para a mesma pessoa — 168
   * contatos na empresa 10, medidos em 2026-08-24.
   */
  it("adota o atendimento da conexão ANTIGA do mesmo número", async () => {
    const antigo = { id: 70, whatsappId: 20, update: jest.fn() };
    mock(Whatsapp.findAll).mockResolvedValue([{ id: 20 }, { id: 25 }]);
    mock(Ticket.findOne)
      .mockResolvedValueOnce(null) // nada na conexão de hoje
      .mockResolvedValueOnce(antigo); // mas há no id antigo do mesmo número

    await HandleHistorySync(payload());

    expect(mock(Ticket.create)).not.toHaveBeenCalled();
    expect(antigo.update).toHaveBeenCalledWith(
      { whatsappId: 25 },
      { silent: true }
    );
    expect(mock(GravarMensagemDoHistorico).mock.calls[0][0].ticket).toBe(
      antigo
    );
  });

  it("adota o atendimento ÓRFÃO deixado pela conexão apagada", async () => {
    // `Tickets.whatsappId` é SET NULL: apagar a conexão não apaga o ticket.
    const orfao = { id: 71, whatsappId: null, update: jest.fn() };
    mock(Whatsapp.findAll).mockResolvedValue([]);
    mock(Whatsapp.count).mockResolvedValue(1);
    mock(Ticket.findOne)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(orfao);

    await HandleHistorySync(payload());

    expect(mock(Ticket.create)).not.toHaveBeenCalled();
    expect(orfao.update).toHaveBeenCalledWith(
      { whatsappId: 25 },
      { silent: true }
    );
  });

  it("com DUAS conexões, órfão não é adotado — seria palpite", async () => {
    /*
     * Órfão não guarda por qual número passou. Na Ritech (Varejo e Atacado) a
     * adoção juntaria a conversa dos dois números num ticket só.
     */
    mock(Whatsapp.findAll).mockResolvedValue([]);
    mock(Whatsapp.count).mockResolvedValue(2);
    mock(Ticket.findOne).mockResolvedValue(null);

    await HandleHistorySync(payload());

    // Duas chamadas seriam a busca por órfão; só pode haver uma.
    expect(mock(Ticket.findOne)).toHaveBeenCalledTimes(1);
    expect(mock(Ticket.create)).toHaveBeenCalled();
  });

  it("a adoção é SILENT e não mexe em status nem em unreadMessages", async () => {
    /*
     * A lista de atendimentos ordena por `updatedAt`: sem `silent`, milhares
     * de conversas antigas pulariam para o topo.
     */
    const antigo = { id: 72, whatsappId: 20, update: jest.fn() };
    mock(Whatsapp.findAll).mockResolvedValue([{ id: 20 }]);
    mock(Ticket.findOne)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(antigo);

    await HandleHistorySync(payload());

    const [valores, opcoes] = antigo.update.mock.calls[0];
    expect(Object.keys(valores)).toEqual(["whatsappId"]);
    expect(opcoes).toEqual({ silent: true });
  });

  it("achando na PRÓPRIA conexão, não procura mais nada", async () => {
    const meu = { id: 73, update: jest.fn() };
    mock(Ticket.findOne).mockResolvedValueOnce(meu);

    await HandleHistorySync(payload());

    expect(mock(Ticket.findOne)).toHaveBeenCalledTimes(1);
    expect(mock(Whatsapp.findAll)).not.toHaveBeenCalled();
    expect(meu.update).not.toHaveBeenCalled();
  });
});

describe("resistência a payload ruim", () => {
  it("uma conversa que estoura não derruba as outras", async () => {
    /*
     * A Meta não reenvia o chunk: o que já foi gravado se perderia junto.
     */
    mock(CreateOrUpdateContactService)
      .mockRejectedValueOnce(new Error("contato ruim"))
      .mockResolvedValue({ id: 13 });

    const doisThreads = {
      metadata: { display_phone_number: "5511999990000", phone_number_id: PHONE_ID },
      history: [
        {
          metadata: { phase: 0, chunk_order: 1, progress: 10 },
          threads: [
            { id: "5511111111111", messages: [{ id: "a", timestamp: "1" }] },
            { id: "5522222222222", messages: [{ id: "b", timestamp: "1" }] }
          ]
        }
      ]
    };

    await HandleHistorySync(doisThreads);

    expect(mock(GravarMensagemDoHistorico)).toHaveBeenCalledTimes(1);
  });

  it("thread sem mensagem não cria ticket", async () => {
    await HandleHistorySync({
      metadata: { phone_number_id: PHONE_ID },
      history: [{ metadata: {}, threads: [{ id: "5511888887777", messages: [] }] }]
    });

    expect(mock(Ticket.create)).not.toHaveBeenCalled();
  });
});

describe("contatos do app", () => {
  it("usa o nome do contato, não o telefone", async () => {
    await HandleSmbAppStateSync({
      metadata: { phone_number_id: PHONE_ID },
      state_sync: [
        { contact: { full_name: "João da Silva", phone_number: "+55 11 88888-7777" } }
      ]
    });

    const arg = mock(CreateOrUpdateContactService).mock.calls[0][0];
    expect(arg.name).toBe("João da Silva");
    expect(arg.number).toBe("5511888887777");
    expect(arg.companyId).toBe(EMPRESA);
  });

  it("sem nome, cai no telefone em vez de gravar vazio", async () => {
    await HandleSmbAppStateSync({
      metadata: { phone_number_id: PHONE_ID },
      state_sync: [{ contact: { phone_number: "5511888887777" } }]
    });

    expect(mock(CreateOrUpdateContactService).mock.calls[0][0].name).toBe(
      "5511888887777"
    );
  });
});
