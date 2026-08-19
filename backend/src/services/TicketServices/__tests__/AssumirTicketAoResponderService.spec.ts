/*
 * Quem responde pelo painel assume o atendimento: o ticket sai da aba FixIA
 * (`pending`) e vai para Equipe (`open`).
 *
 * O que importa aqui é QUANDO a promoção acontece e quando ela não pode
 * acontecer. Errar para o lado de mover demais reatribui atendimento de um
 * colega e pausa o agente de IA onde ninguém assumiu; errar para o lado de
 * não mover devolve o defeito original — 643 tickets empilhados numa aba só.
 */
jest.mock("../UpdateTicketService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({}))
}));
jest.mock("../../SettingServices/ListSettingsServiceOne", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import AssumirTicketAoResponderService from "../AssumirTicketAoResponderService";
import UpdateTicketService from "../UpdateTicketService";
import ListSettingsServiceOne from "../../SettingServices/ListSettingsServiceOne";

const atualizar = UpdateTicketService as unknown as jest.Mock;
const lerSetting = ListSettingsServiceOne as unknown as jest.Mock;

const ticket = (status: string) => ({ id: 55, status } as any);

const ligado = () => lerSetting.mockResolvedValue({ value: "enabled" });

describe("AssumirTicketAoResponderService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("move o pendente para Equipe com o atendente que respondeu", async () => {
    ligado();

    await AssumirTicketAoResponderService(ticket("pending"), 40, 9);

    expect(atualizar).toHaveBeenCalledTimes(1);
    expect(atualizar).toHaveBeenCalledWith(
      expect.objectContaining({
        ticketId: 55,
        companyId: 9,
        ticketData: { status: "open", userId: 40 }
      })
    );
  });

  it("não toca em atendimento que JÁ está aberto", async () => {
    // Responder num ticket que já é de alguém não pode reatribuí-lo a quem
    // digitou — o dono continua sendo o dono.
    ligado();

    await AssumirTicketAoResponderService(ticket("open"), 41, 9);

    expect(atualizar).not.toHaveBeenCalled();
  });

  it("não reabre atendimento encerrado", async () => {
    ligado();

    await AssumirTicketAoResponderService(ticket("closed"), 41, 9);

    expect(atualizar).not.toHaveBeenCalled();
  });

  it("não faz nada com a chave desligada — é o padrão do sistema", async () => {
    lerSetting.mockResolvedValue(null);

    await AssumirTicketAoResponderService(ticket("pending"), 40, 9);

    expect(atualizar).not.toHaveBeenCalled();
  });

  it("não faz nada com a chave gravada como 'disabled'", async () => {
    lerSetting.mockResolvedValue({ value: "disabled" });

    await AssumirTicketAoResponderService(ticket("pending"), 40, 9);

    expect(atualizar).not.toHaveBeenCalled();
  });

  it("nem chega a consultar a chave quando o ticket não está pendente", async () => {
    // A guarda barata vem antes da ida ao banco: o `store` passa por aqui em
    // TODA mensagem enviada do painel.
    await AssumirTicketAoResponderService(ticket("open"), 40, 9);

    expect(lerSetting).not.toHaveBeenCalled();
  });

  it("sem usuário identificado, não move", async () => {
    ligado();

    await AssumirTicketAoResponderService(ticket("pending"), 0, 9);

    expect(atualizar).not.toHaveBeenCalled();
  });

  it("falha ao promover NÃO sobe — a mensagem já saiu", async () => {
    ligado();
    atualizar.mockRejectedValueOnce(new Error("banco fora"));

    await expect(
      AssumirTicketAoResponderService(ticket("pending"), 40, 9)
    ).resolves.toBeUndefined();
  });
});
