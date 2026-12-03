import { acharOpcaoDaPresenca, lerOpcoesDaPresenca } from "../presencaNoAgendamento";

describe("lerOpcoesDaPresenca", () => {
  it("lixo e vazio viram lista vazia (o botão registra direto)", () => {
    expect(lerOpcoesDaPresenca(null)).toEqual([]);
    expect(lerOpcoesDaPresenca("{quebrado")).toEqual([]);
    expect(lerOpcoesDaPresenca('{"nome":"x"}')).toEqual([]);
  });

  it("lê nome e destino, e destino inválido vira nulo", () => {
    expect(
      lerOpcoesDaPresenca(JSON.stringify([{ nome: " Fechou ", destino: 12 }, { nome: "Não fechou", destino: "abc" }]))
    ).toEqual([
      { nome: "Fechou", destino: 12 },
      { nome: "Não fechou", destino: null }
    ]);
  });

  it("tira nome em branco e repetido (sem acento/maiúscula)", () => {
    expect(
      lerOpcoesDaPresenca([{ nome: "" }, { nome: "Não fechou" }, { nome: "NAO FECHOU", destino: 3 }]).map(o => o.nome)
    ).toEqual(["Não fechou"]);
  });

  it("corta o nome e para em 8 opções", () => {
    const muitas = Array.from({ length: 12 }, (_, i) => ({ nome: `Opção ${i} ${"x".repeat(60)}` }));
    const lidas = lerOpcoesDaPresenca(muitas);
    expect(lidas).toHaveLength(8);
    expect(lidas[0].nome.length).toBe(40);
  });
});

describe("acharOpcaoDaPresenca", () => {
  const opcoes = [{ nome: "Não fechou", destino: null }, { nome: "Fechou", destino: 5 }];
  it("acha pelo nome sem acento/maiúscula", () => {
    expect(acharOpcaoDaPresenca(opcoes, "nao FECHOU")?.nome).toBe("Não fechou");
  });
  it("nome desconhecido ou vazio é nulo", () => {
    expect(acharOpcaoDaPresenca(opcoes, "Talvez")).toBeNull();
    expect(acharOpcaoDaPresenca(opcoes, null)).toBeNull();
  });
});
