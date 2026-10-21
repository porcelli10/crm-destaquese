import { cortarParaOCard } from "../ListTicketsServiceKanban";

describe("cortarParaOCard", () => {
  it("corta texto acima do teto e marca com reticências", () => {
    expect(cortarParaOCard("a".repeat(130), 120)).toBe(`${"a".repeat(120)}…`);
  });

  it("não mexe no que cabe, nem em não-texto", () => {
    expect(cortarParaOCard("terça, 01/09 às 12:30", 120)).toBe("terça, 01/09 às 12:30");
    expect(cortarParaOCard(null, 120)).toBeNull();
    expect(cortarParaOCard(42, 120)).toBe(42);
  });
});
