/*
 * O popup de "atendimento atribuído a você".
 *
 * O que estes testes protegem é o SILÊNCIO: quase todo defeito possível aqui é
 * um aviso que não sai (ou que sai para a pessoa errada), e nenhum deles dá
 * erro em lugar nenhum.
 */
const mockEmits: { sala: string; evento: string; payload: any }[] = [];
let salaAtual = "";

jest.mock("../../../libs/socket", () => {
  const cadeia: any = {
    to: (sala: string) => {
      salaAtual = sala;
      return cadeia;
    },
    emit: (evento: string, payload: any) => {
      mockEmits.push({ sala: salaAtual, evento, payload });
      return cadeia;
    }
  };
  return { getIO: () => cadeia };
});

jest.mock("../../SettingServices/ListSettingsServiceOne", () => ({
  __esModule: true,
  default: jest.fn(async () => undefined)
}));

jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Setting", () => ({ __esModule: true, default: {} }));

import NotificarAtribuicaoService from "../NotificarAtribuicaoService";
import ListSettingsServiceOne from "../../SettingServices/ListSettingsServiceOne";

const mock = (fn: any) => fn as jest.Mock;

const ticketFake: any = {
  id: 42,
  uuid: "uuid-42",
  userId: 54,
  contact: { name: "João Silva" },
  whatsapp: { name: "Atacado" }
};

describe("NotificarAtribuicaoService", () => {
  beforeEach(() => {
    mockEmits.length = 0;
    salaAtual = "";
    mock(ListSettingsServiceOne).mockResolvedValue(undefined);
  });

  it("avisa SÓ a sala do atendente que recebeu", async () => {
    await NotificarAtribuicaoService({ ticket: ticketFake, companyId: 21 });

    expect(mockEmits).toHaveLength(1);
    expect(mockEmits[0].sala).toBe("user-54");
    expect(mockEmits[0].evento).toBe("company-21-ticketAssigned");
    expect(mockEmits[0].payload).toMatchObject({
      ticketId: 42,
      uuid: "uuid-42",
      contactName: "João Silva",
      connectionName: "Atacado"
    });
  });

  it("leva o nome da automação quando quem atribuiu foi ela", async () => {
    await NotificarAtribuicaoService({
      ticket: ticketFake,
      companyId: 21,
      automacao: "Varejo → Karine"
    });

    expect(mockEmits[0].payload.automacao).toBe("Varejo → Karine");
  });

  /*
   * O caso mais fácil de errar: aceitar o PRÓPRIO atendimento também atribui o
   * ticket a alguém, e um popup ali seria o sistema anunciando o clique que a
   * pessoa acabou de dar.
   */
  it("não avisa quem fez a ação", async () => {
    await NotificarAtribuicaoService({
      ticket: ticketFake,
      companyId: 21,
      actionUserId: 54
    });

    expect(mockEmits).toHaveLength(0);
  });

  it("avisa quando quem transferiu foi OUTRA pessoa", async () => {
    await NotificarAtribuicaoService({
      ticket: ticketFake,
      companyId: 21,
      actionUserId: 55
    });

    expect(mockEmits).toHaveLength(1);
  });

  it("a caixa desmarcada na automação silencia o aviso", async () => {
    await NotificarAtribuicaoService({
      ticket: ticketFake,
      companyId: 21,
      ativo: false
    });

    expect(mockEmits).toHaveLength(0);
  });

  /*
   * Ausente = LIGADO. Se o padrão fosse desligado, o recurso subiria invisível
   * em todas as empresas e ninguém descobriria que existe.
   */
  it("setting ausente avisa; só o 'disabled' explícito desliga", async () => {
    await NotificarAtribuicaoService({ ticket: ticketFake, companyId: 21 });
    expect(mockEmits).toHaveLength(1);

    mock(ListSettingsServiceOne).mockResolvedValue({ value: "disabled" });
    await NotificarAtribuicaoService({ ticket: ticketFake, companyId: 21 });
    expect(mockEmits).toHaveLength(1);

    mock(ListSettingsServiceOne).mockResolvedValue({ value: "enabled" });
    await NotificarAtribuicaoService({ ticket: ticketFake, companyId: 21 });
    expect(mockEmits).toHaveLength(2);
  });

  it("ticket sem dono não gera aviso", async () => {
    await NotificarAtribuicaoService({
      ticket: { ...ticketFake, userId: null },
      companyId: 21
    });

    expect(mockEmits).toHaveLength(0);
  });

  /*
   * Roda no fim de transferir e de arrastar card: um erro ao AVISAR não pode
   * desfazer a atribuição que já aconteceu.
   */
  it("nunca lança quando a leitura do setting falha", async () => {
    mock(ListSettingsServiceOne).mockRejectedValue(new Error("banco fora"));

    await expect(
      NotificarAtribuicaoService({ ticket: ticketFake, companyId: 21 })
    ).resolves.toBeUndefined();
    expect(mockEmits).toHaveLength(0);
  });
});
