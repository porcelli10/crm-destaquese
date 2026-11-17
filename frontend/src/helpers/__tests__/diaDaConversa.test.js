import { rotuloDoDia, abreDiaNovo, dataEHoraCompletas } from "../diaDaConversa";

// Datas montadas no fuso local, para o teste valer em qualquer máquina.
const agora = new Date(2026, 10, 17, 10, 0); // terça, 17/11/2026

describe("rotuloDoDia", () => {
  it("hoje e ontem", () => {
    expect(rotuloDoDia(new Date(2026, 10, 17, 0, 5), agora)).toBe("Hoje");
    expect(rotuloDoDia(new Date(2026, 10, 16, 23, 59), agora)).toBe("Ontem");
  });

  it("dia da semana até 6 dias atrás", () => {
    expect(rotuloDoDia(new Date(2026, 10, 15, 12), agora)).toBe("Domingo");
    expect(rotuloDoDia(new Date(2026, 10, 11, 12), agora)).toBe("Quarta-feira");
  });

  it("7 dias ou mais vira data", () => {
    expect(rotuloDoDia(new Date(2026, 10, 10, 12), agora)).toBe("10 de novembro");
    expect(rotuloDoDia(new Date(2025, 11, 31, 12), agora)).toBe(
      "31 de dezembro de 2025"
    );
  });

  it("data no futuro não vira dia da semana", () => {
    expect(rotuloDoDia(new Date(2026, 10, 19, 12), agora)).toBe("19 de novembro");
  });

  it("aceita string ISO e ignora lixo", () => {
    expect(rotuloDoDia(new Date(2026, 10, 17, 9).toISOString(), agora)).toBe("Hoje");
    expect(rotuloDoDia("não é data", agora)).toBe("");
  });
});

describe("abreDiaNovo", () => {
  const m = (d) => ({ createdAt: d.toISOString() });
  const lista = [
    m(new Date(2026, 10, 16, 22)),
    m(new Date(2026, 10, 16, 23)),
    m(new Date(2026, 10, 17, 8)),
  ];

  it("a primeira sempre abre", () => {
    expect(abreDiaNovo(lista, 0)).toBe(true);
  });

  it("mesmo dia não abre; dia novo abre — inclusive a ÚLTIMA da lista", () => {
    expect(abreDiaNovo(lista, 1)).toBe(false);
    expect(abreDiaNovo(lista, 2)).toBe(true);
  });
});

describe("dataEHoraCompletas", () => {
  it("formata", () => {
    expect(dataEHoraCompletas(new Date(2026, 10, 17, 9, 7))).toBe("17/11/2026 às 09:07");
  });
});
