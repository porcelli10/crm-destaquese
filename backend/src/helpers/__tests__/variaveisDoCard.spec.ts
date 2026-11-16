import {
  componentesPorContato,
  conferirVariaveis
} from "../variaveisDaCampanha";

describe("variáveis de template por automação", () => {
  const contato = {
    name: "Maria Souza",
    number: "5511999990000",
    camposDoCard: { "valor da promocao": "R$ 99,90" }
  };

  it("sem mapa, não monta parâmetro (template sem variável)", () => {
    expect(componentesPorContato(null, contato)).toEqual({ ok: true });
  });

  it("nome do contato e campo do card, sem ligar para acento e maiúscula", () => {
    const r = componentesPorContato(
      JSON.stringify({
        "1": { origem: "contato", campo: "primeiroNome", padrao: "cliente" },
        "2": { origem: "card", campo: "Valor da Promoção" }
      }),
      contato
    );
    expect(r.ok).toBe(true);
    expect(r.components).toEqual([
      {
        type: "body",
        parameters: [
          { type: "text", text: "Maria" },
          { type: "text", text: "R$ 99,90" }
        ]
      }
    ]);
  });

  it("campo do card vazio e sem reserva não envia, e diz qual campo", () => {
    const r = componentesPorContato(
      { "1": { origem: "card", campo: "Cupom" } },
      contato
    );
    expect(r.ok).toBe(false);
    expect(r.motivo).toContain('"Cupom"');
  });

  it("campo do card vazio usa a reserva", () => {
    const r = componentesPorContato(
      { "1": { origem: "card", campo: "Cupom", padrao: "BEMVINDO" } },
      contato
    );
    expect(r.components?.[0].parameters[0].text).toBe("BEMVINDO");
  });

  it("campo do card sem nome é recusado ao salvar", () => {
    expect(conferirVariaveis({ "1": { origem: "card", campo: "" } })).toHaveLength(1);
  });
});
