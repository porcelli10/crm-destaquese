import { podeVerTodasAsConversas } from "../podeVerTodasAsConversas";

describe("podeVerTodasAsConversas", () => {
  it("admin vê tudo", () => {
    expect(podeVerTodasAsConversas({ profile: "admin" })).toBe(true);
  });
  it("user com a opção ligada vê tudo", () => {
    expect(
      podeVerTodasAsConversas({ profile: "user", verTodasConversas: true })
    ).toBe(true);
  });
  it("user sem a opção não vê", () => {
    expect(podeVerTodasAsConversas({ profile: "user" })).toBe(false);
    expect(
      podeVerTodasAsConversas({ profile: "user", verTodasConversas: false })
    ).toBe(false);
  });
  it("sem usuário não vê", () => {
    expect(podeVerTodasAsConversas(null)).toBe(false);
  });
});
