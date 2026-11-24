import { quemAbriuAOs } from "../serviceOrders";

describe("quemAbriuAOs", () => {
  it("usa o usuário que criou a O.S.", () => {
    expect(quemAbriuAOs({ user: { name: "Ana" } })).toBe("Ana");
  });

  it("sem usuário, usa o primeiro registro do histórico", () => {
    const statusHistory = JSON.stringify([
      { status: "aberto", userName: "Automação «Agendamento»" },
      { status: "avaliacao", userName: "Ana" }
    ]);
    expect(quemAbriuAOs({ statusHistory })).toBe("Automação «Agendamento»");
  });

  it("histórico ilegível ou ausente devolve null", () => {
    expect(quemAbriuAOs({ statusHistory: "{quebrado" })).toBeNull();
    expect(quemAbriuAOs({})).toBeNull();
    expect(quemAbriuAOs(null)).toBeNull();
  });
});
