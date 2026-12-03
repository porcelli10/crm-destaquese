import { ehVendaRepetida, JANELA_VENDA_REPETIDA_MS } from "../vendaRepetida";

const agora = new Date("2026-11-28T16:16:15Z").getTime();
const ha = (ms: number) => new Date(agora - ms);

describe("ehVendaRepetida", () => {
  it("o caso do Jeferson: 799 lançado e 799 de novo 6 s depois", () => {
    expect(ehVendaRepetida({ value: "799.00", previousValue: "0.00", createdAt: ha(6000) }, 799, agora)).toBe(true);
  });

  it("repetição de uma venda nova também conta (total − anterior)", () => {
    expect(ehVendaRepetida({ value: 1598, previousValue: 799, createdAt: ha(3000) }, 799, agora)).toBe(true);
  });

  it("valor diferente passa", () => {
    expect(ehVendaRepetida({ value: 799, previousValue: 0, createdAt: ha(6000) }, 800, agora)).toBe(false);
  });

  it("mesmo valor depois da janela passa (o cliente comprou de novo)", () => {
    expect(
      ehVendaRepetida({ value: 799, previousValue: 0, createdAt: ha(JANELA_VENDA_REPETIDA_MS + 1) }, 799, agora)
    ).toBe(false);
  });

  it("sem lançamento anterior ou valor zerado passa", () => {
    expect(ehVendaRepetida(null, 799, agora)).toBe(false);
    expect(ehVendaRepetida({ value: 0, previousValue: 0, createdAt: ha(1000) }, 0, agora)).toBe(false);
  });

  it("centavos: 2,95 + 2,95", () => {
    expect(ehVendaRepetida({ value: "2.95", previousValue: "0.00", createdAt: ha(20000) }, 2.95, agora)).toBe(true);
  });
});
