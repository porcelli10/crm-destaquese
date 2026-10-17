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

  it("não toca em atendimento aberto que JÁ tem dono", async () => {
    // Responder num ticket que já é de alguém não pode reatribuí-lo a quem
    // digitou — o dono continua sendo o dono.
    ligado();

    await AssumirTicketAoResponderService(
      { id: 55, status: "open", userId: 9 } as any,
      41,
      9
    );

    expect(atualizar).not.toHaveBeenCalled();
  });

  /*
   * 2026-10-17: o agente de IA atende em `open` sem dono, e o campo de
   * resposta libera em `open`. Responder ali passa a assumir — 483 tickets em
   * 7 dias tinham resposta de atendente e nenhum dono.
   */
  it("assume o atendimento aberto SEM dono para quem respondeu", async () => {
    ligado();

    await AssumirTicketAoResponderService(ticket("open"), 41, 9);

    expect(atualizar).toHaveBeenCalledWith(
      expect.objectContaining({
        ticketId: 55,
        ticketData: { status: "open", userId: 41 }
      })
    );
  });

  it("não reabre atendimento encerrado", async () => {
    ligado();

    await AssumirTicketAoResponderService(ticket("closed"), 41, 9);

    expect(atualizar).not.toHaveBeenCalled();
  });

  it("sem chave gravada, assume — ligado é o padrão desde 2026-10-17", async () => {
    lerSetting.mockResolvedValue(null);

    await AssumirTicketAoResponderService(ticket("pending"), 40, 9);

    expect(atualizar).toHaveBeenCalledTimes(1);
  });

  it("não faz nada com a chave gravada como 'disabled'", async () => {
    lerSetting.mockResolvedValue({ value: "disabled" });

    await AssumirTicketAoResponderService(ticket("pending"), 40, 9);

    expect(atualizar).not.toHaveBeenCalled();
  });

  it("nem chega a consultar a chave quando o ticket já tem dono", async () => {
    // A guarda barata vem antes da ida ao banco: o `store` passa por aqui em
    // TODA mensagem enviada do painel.
    await AssumirTicketAoResponderService(
      { id: 55, status: "open", userId: 9 } as any,
      40,
      9
    );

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
