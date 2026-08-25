import NotificarSuporteService from "../NotificarSuporteService";
import Ticket from "../../../models/Ticket";
import ListSettingsServiceOne from "../../SettingServices/ListSettingsServiceOne";

jest.mock("../../../models/Ticket");
jest.mock("../../SettingServices/ListSettingsServiceOne");
/*
 * Fabrica, e nao automock: o `libs/socket` puxa a configuracao de JWT na
 * CARGA do modulo, e ela nao existe no ambiente de teste. Sem a fabrica a
 * suite nem chega a rodar. Mesma armadilha ja documentada nos testes de
 * Kanban.
 *
 * O prefixo `mock` no nome e o que o jest permite referenciar de dentro da
 * fabrica, que ele iça para cima dos imports.
 */
var mockCapturado: any = {};

jest.mock("../../../libs/socket", () => ({
  getIO: () => {
    if (mockCapturado.explodir) throw new Error("Socket IO not initialized");
    return {
      to: (sala: string) => {
        mockCapturado.sala = sala;
        return {
          emit: (evento: string, payload: any) => {
            mockCapturado.evento = evento;
            mockCapturado.payload = payload;
          }
        };
      }
    };
  }
}));

const mockTicket = Ticket as jest.Mocked<typeof Ticket>;
const mockSetting = ListSettingsServiceOne as jest.Mock;

const ticketFalso = (extra: any = {}) => ({
  id: 77,
  uuid: "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
  status: "pending",
  userId: null,
  contact: { id: 5, name: "Maria" },
  whatsapp: { id: 3, name: "Varejo" },
  ...extra
});

describe("NotificarSuporteService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Object.keys(mockCapturado).forEach(k => delete mockCapturado[k]);
    mockSetting.mockResolvedValue(null);
    mockTicket.findOne = jest.fn().mockResolvedValue(ticketFalso());
  });

  /*
   * O ponto do recurso: a coluna Suporte é a fila de handoff e NINGUÉM é o
   * dono ainda. Mandar para `user-<id>` seria escolher um destinatário que não
   * existe.
   */
  it("avisa a EMPRESA INTEIRA, não uma pessoa", async () => {
    await NotificarSuporteService({ ticketId: 77, companyId: 21 });

    expect(mockCapturado.sala).toBe("company-21-mainchannel");
    expect(mockCapturado.sala).not.toMatch(/^user-/);
    expect(mockCapturado.evento).toBe("company-21-ticketSupport");
  });

  it("leva contato e conexão para a faixa ter o que escrever", async () => {
    await NotificarSuporteService({ ticketId: 77, companyId: 21 });

    expect(mockCapturado.payload).toEqual(
      expect.objectContaining({
        ticketId: 77,
        uuid: "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
        contactName: "Maria",
        connectionName: "Varejo"
      })
    );
  });

  /*
   * Como o aviso vai para todos, ele volta também para quem moveu o card. É a
   * TELA que ignora, e para isso ela precisa saber quem foi.
   */
  it("diz quem moveu, para a tela dele não mostrar o próprio clique", async () => {
    await NotificarSuporteService({
      ticketId: 77,
      companyId: 21,
      actionUserId: 9
    });

    expect(mockCapturado.payload.movedBy).toBe(9);
  });

  it("sem pessoa por trás (agente de IA, API externa) o movedBy é nulo", async () => {
    await NotificarSuporteService({ ticketId: 77, companyId: 21 });

    expect(mockCapturado.payload.movedBy).toBeNull();
  });

  describe("o interruptor por empresa", () => {
    it("ausente = LIGADO — o padrão útil é avisar", async () => {
      mockSetting.mockResolvedValue(null);

      await NotificarSuporteService({ ticketId: 77, companyId: 21 });

      expect(mockCapturado.evento).toBeDefined();
    });

    it("só o disabled explícito desliga", async () => {
      mockSetting.mockResolvedValue({ value: "disabled" });

      await NotificarSuporteService({ ticketId: 77, companyId: 21 });

      expect(mockCapturado.evento).toBeUndefined();
      // Nem chega a consultar o ticket.
      expect(mockTicket.findOne).not.toHaveBeenCalled();
    });

    it("enabled explícito avisa", async () => {
      mockSetting.mockResolvedValue({ value: "enabled" });

      await NotificarSuporteService({ ticketId: 77, companyId: 21 });

      expect(mockCapturado.evento).toBeDefined();
    });
  });

  it("ticket que não existe não vira aviso", async () => {
    mockTicket.findOne = jest.fn().mockResolvedValue(null);

    await NotificarSuporteService({ ticketId: 77, companyId: 21 });

    expect(mockCapturado.evento).toBeUndefined();
  });

  /*
   * Ele roda no meio de arrastar um card e de a API externa mover o
   * atendimento: um erro ao AVISAR não pode desfazer o que aconteceu.
   */
  it("NUNCA lança — nem quando o socket não existe", async () => {
    mockCapturado.explodir = true;

    await expect(
      NotificarSuporteService({ ticketId: 77, companyId: 21 })
    ).resolves.toBeUndefined();
  });

  it("NUNCA lança — nem quando a consulta do ticket falha", async () => {
    mockTicket.findOne = jest.fn().mockRejectedValue(new Error("banco fora"));

    await expect(
      NotificarSuporteService({ ticketId: 77, companyId: 21 })
    ).resolves.toBeUndefined();
  });

  it("a empresa entra na BUSCA do ticket, não numa conferência depois", async () => {
    await NotificarSuporteService({ ticketId: 77, companyId: 21 });

    expect(mockTicket.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 77, companyId: 21 })
      })
    );
  });
});
