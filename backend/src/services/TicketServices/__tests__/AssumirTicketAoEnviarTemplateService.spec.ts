/*
 * Quem dispara um message template pelo painel assume o atendimento: o ticket
 * criado pelo `send-to` sai de `pending` (FixIA) e vai para `open` (Equipe),
 * com o atendente vinculado.
 *
 * O que importa aqui é QUANDO a promoção acontece, e que ela nunca derrube o
 * envio: o template já saiu quando este serviço roda, e um erro devolvido ao
 * painel faria o atendente reenviar uma mensagem que o cliente já recebeu.
 *
 * Ao contrário do irmão `AssumirTicketAoResponderService`, aqui NÃO há ajuste
 * por empresa — o teste "não consulta ajuste nenhum" é o que impede alguém de
 * colar aquela regra aqui e fazer o botão não funcionar em 15 das 16 empresas.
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

import AssumirTicketAoEnviarTemplateService from "../AssumirTicketAoEnviarTemplateService";
import UpdateTicketService from "../UpdateTicketService";
import ListSettingsServiceOne from "../../SettingServices/ListSettingsServiceOne";

const atualizar = UpdateTicketService as unknown as jest.Mock;
const lerSetting = ListSettingsServiceOne as unknown as jest.Mock;

const ticket = (status: string) => ({ id: 55, status } as any);

describe("AssumirTicketAoEnviarTemplateService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("move o pendente para Equipe com quem enviou o template", async () => {
    await AssumirTicketAoEnviarTemplateService(ticket("pending"), "40", 9);

    expect(atualizar).toHaveBeenCalledTimes(1);
    expect(atualizar).toHaveBeenCalledWith(
      expect.objectContaining({
        ticketId: 55,
        companyId: 9,
        ticketData: { status: "open", userId: 40 },
        actionUserId: "40"
      })
    );
  });

  it("aceita o id do usuário como número, não só como string", async () => {
    await AssumirTicketAoEnviarTemplateService(ticket("pending"), 40, 9);

    expect(atualizar).toHaveBeenCalledWith(
      expect.objectContaining({
        ticketData: { status: "open", userId: 40 },
        actionUserId: "40"
      })
    );
  });

  /*
   * A régua é a mesma de responder pelo painel: `pending` e `open` SEM dono
   * viram `open` com dono. Promover um ticket que já é de outra pessoa
   * reatribuiria o atendimento dela para quem só mandou um template.
   */
  it.each(["closed", "group"])(
    "não toca no ticket em %s",
    async status => {
      await AssumirTicketAoEnviarTemplateService(ticket(status), "40", 9);
      expect(atualizar).not.toHaveBeenCalled();
    }
  );

  it("não toca no ticket aberto que já tem dono", async () => {
    await AssumirTicketAoEnviarTemplateService(
      { id: 55, status: "open", userId: 9 } as any,
      "40",
      9
    );
    expect(atualizar).not.toHaveBeenCalled();
  });

  it("assume o ticket aberto SEM dono (2026-10-17)", async () => {
    await AssumirTicketAoEnviarTemplateService(ticket("open"), "40", 9);
    expect(atualizar).toHaveBeenCalledTimes(1);
  });

  /*
   * A API externa (`sendExternal`) autentica pelo token da CONEXÃO: não há
   * pessoa para vincular. Sem esta guarda o ticket iria para a aba Equipe sem
   * ninguém tocando nele — pior do que ficar em FixIA, porque a Equipe mostra
   * ao atendente só o que é dele e o card ficaria invisível para todos.
   */
  it("não assume quando não há usuário", async () => {
    await AssumirTicketAoEnviarTemplateService(ticket("pending"), null, 9);
    await AssumirTicketAoEnviarTemplateService(ticket("pending"), undefined, 9);
    await AssumirTicketAoEnviarTemplateService(ticket("pending"), "", 9);

    expect(atualizar).not.toHaveBeenCalled();
  });

  it("não assume com id de usuário ilegível", async () => {
    await AssumirTicketAoEnviarTemplateService(ticket("pending"), "abc", 9);
    expect(atualizar).not.toHaveBeenCalled();
  });

  /*
   * Este é o teste que guarda a decisão: aqui é incondicional. Se alguém
   * copiar o `assumirAoResponder` para cá, este teste quebra.
   */
  it("não consulta ajuste nenhum — a promoção é incondicional", async () => {
    await AssumirTicketAoEnviarTemplateService(ticket("pending"), "40", 9);

    expect(lerSetting).not.toHaveBeenCalled();
    expect(atualizar).toHaveBeenCalledTimes(1);
  });

  /*
   * Best-effort: o template já foi entregue ao cliente quando isto roda.
   */
  it("engole a falha do UpdateTicketService", async () => {
    atualizar.mockRejectedValueOnce(new Error("banco fora"));

    await expect(
      AssumirTicketAoEnviarTemplateService(ticket("pending"), "40", 9)
    ).resolves.toBeUndefined();
  });
});
