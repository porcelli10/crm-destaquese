import { enterEnvia } from "../enterEnvia";

describe("computador", () => {
  it("Enter envia", () => {
    expect(enterEnvia({ key: "Enter", shiftKey: false, toque: false })).toBe(true);
  });

  it("Shift+Enter pula linha", () => {
    expect(enterEnvia({ key: "Enter", shiftKey: true, toque: false })).toBe(false);
  });

  it("outra tecla não envia", () => {
    expect(enterEnvia({ key: "a", shiftKey: false, toque: false })).toBe(false);
  });
});

describe("celular", () => {
  it("Enter pula linha — só o botão envia", () => {
    expect(enterEnvia({ key: "Enter", shiftKey: false, toque: true })).toBe(false);
  });
});
