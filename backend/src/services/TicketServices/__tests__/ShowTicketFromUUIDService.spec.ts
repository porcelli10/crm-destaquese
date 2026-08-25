import ShowTicketUUIDService from "../ShowTicketFromUUIDService";
import Ticket from "../../../models/Ticket";
import Message from "../../../models/Message";

jest.mock("../../../models/Ticket");
// O serviço consulta a última mensagem RECEBIDA depois de achar o ticket —
// é dela que sai o contador da janela de 24h.
jest.mock("../../../models/Message");

const mockTicket = Ticket as jest.Mocked<typeof Ticket>;
const mockMessage = Message as jest.Mocked<typeof Message>;

const UUID_VALIDO = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";

describe("ShowTicketUUIDService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTicket.findOne = jest.fn().mockResolvedValue({
      id: 1,
      uuid: UUID_VALIDO,
      setDataValue: jest.fn()
    });
    mockMessage.findOne = jest.fn().mockResolvedValue(null);
  });

  /*
   * `Tickets.uuid` é coluna `uuid` no Postgres: texto fora do formato derruba
   * a requisição com `invalid input syntax for type uuid` — um 500 com pilha
   * no log, quando a resposta certa é "não existe".
   *
   * Medido em 2026-08-25: 21 ocorrências em 20 minutos em produção, com o
   * valor literal "undefined" vindo da tela de celular.
   */
  describe("uuid malformado vira 404, sem tocar no banco", () => {
    it.each([
      ["o literal undefined", "undefined"],
      ["o literal null", "null"],
      ["vazio", ""],
      ["texto solto", "abc"],
      ["quase um uuid", "3f2504e0-4f89-41d3-9a0c-0305e82c33"],
      ["com caractere fora do hex", "3f2504e0-4f89-41d3-9a0c-0305e82c330g"],
    ])("%s", async (_rotulo, valor) => {
      const erro = await ShowTicketUUIDService(valor as any).catch(e => e);

      expect(erro.statusCode).toBe(404);
      expect(erro.message).toBe("ERR_NO_TICKET_FOUND");
      // O ponto: nem chega a consultar. É isso que impede o erro de banco.
      expect(mockTicket.findOne).not.toHaveBeenCalled();
    });

    it("nulo e indefinido também", async () => {
      for (const valor of [null, undefined]) {
        const erro = await ShowTicketUUIDService(valor as any).catch(e => e);
        expect(erro.statusCode).toBe(404);
      }
      expect(mockTicket.findOne).not.toHaveBeenCalled();
    });
  });

  describe("uuid válido", () => {
    it("consulta o banco", async () => {
      await ShowTicketUUIDService(UUID_VALIDO);
      expect(mockTicket.findOne).toHaveBeenCalled();
    });

    it("aceita maiúsculas — uuid não distingue caixa", async () => {
      await ShowTicketUUIDService(UUID_VALIDO.toUpperCase());
      expect(mockTicket.findOne).toHaveBeenCalled();
    });

    /*
     * Sem o escopo, um uuid conhecido devolvia o atendimento de QUALQUER
     * cliente do CRM. Ele é aleatório e não se adivinha, mas a régua deste
     * projeto é a mesma em todo lugar: a empresa vem do token.
     */
    it("escopa pela empresa quando ela é informada", async () => {
      await ShowTicketUUIDService(UUID_VALIDO, 21);

      expect(mockTicket.findOne).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ uuid: UUID_VALIDO, companyId: 21 })
        })
      );
    });

    it("sem empresa, não inventa um companyId no where", async () => {
      await ShowTicketUUIDService(UUID_VALIDO);

      const where = (mockTicket.findOne as jest.Mock).mock.calls[0][0].where;
      expect(where).not.toHaveProperty("companyId");
    });

    it("não encontrado continua 404", async () => {
      mockTicket.findOne = jest.fn().mockResolvedValue(null);

      const erro = await ShowTicketUUIDService(UUID_VALIDO).catch(e => e);

      expect(erro.statusCode).toBe(404);
    });
  });
});
