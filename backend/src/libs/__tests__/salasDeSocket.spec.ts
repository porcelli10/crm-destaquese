import { salaDeFila } from "../salasDeSocket";

/*
 * Quem entra na sala (`libs/socket.ts`) e quem emite para ela (os serviços)
 * precisam produzir a MESMA string. Divergir aqui não dá erro em lugar
 * nenhum: o evento simplesmente não chega, e o sintoma é "a tela não atualiza
 * sozinha" — o defeito que os atendentes da IBTECH relataram.
 */
describe("sala de tempo real de uma fila", () => {
  it("com fila, o id já é único e a sala não precisa da empresa", () => {
    expect(salaDeFila(9, 3, "pending")).toBe("queue-3-pending");
    expect(salaDeFila(18, 3, "pending")).toBe("queue-3-pending");
  });

  /*
   * O caso que motivou a função: "null" não é um id, e `queue-null-pending`
   * era uma sala GLOBAL. Todo usuário não-admin com `allTicket: "enabled"`
   * entrava nela, em qualquer empresa, e recebia o payload de atendimento sem
   * fila de todas as outras. A tela ignorava (o nome do evento leva o
   * companyId), mas a mensagem trafegava para o navegador errado.
   */
  it("sem fila, a sala é da EMPRESA — nunca uma sala global", () => {
    expect(salaDeFila(9, null, "pending")).toBe("company-9-queue-null-pending");
    expect(salaDeFila(18, null, "pending")).toBe(
      "company-18-queue-null-pending"
    );
  });

  it("duas empresas sem fila não compartilham sala", () => {
    expect(salaDeFila(9, null, "open")).not.toBe(salaDeFila(18, null, "open"));
  });

  it("undefined é tratado como sem fila", () => {
    expect(salaDeFila(9, undefined, "closed")).toBe(
      "company-9-queue-null-closed"
    );
  });

  it("o sufixo separa os status e as notificações", () => {
    expect(salaDeFila(9, null, "notification")).toBe(
      "company-9-queue-null-notification"
    );
    expect(salaDeFila(9, 3, "closed")).toBe("queue-3-closed");
  });
});
