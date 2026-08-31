import lerLocalizacao, {
  previaDaLocalizacao
} from "../localizacaoDaMensagem";

// O formato real gravado pelos quatro webhooks, medido em produção.
const URL_REAL = "https://maps.google.com/maps?q=-3.0633544921875,-59.933029174805";

describe("lerLocalizacao", () => {
  it("lê o corpo que o CRM grava desde sempre — só a URL", () => {
    expect(lerLocalizacao({ body: URL_REAL })).toEqual({
      latitude: -3.0633544921875,
      longitude: -59.933029174805,
      nome: null,
      endereco: null,
      url: URL_REAL
    });
  });

  it("aceita a mensagem como string, não só como objeto", () => {
    expect(lerLocalizacao(URL_REAL)?.latitude).toBe(-3.0633544921875);
  });

  /*
   * O caso real da empresa 15: o CRM antigo escrevia a assinatura do atendente
   * no começo e o endereço embaixo da URL. A assinatura sai (quem enviou já
   * está no selo do balão) e o endereço fica.
   */
  it("aproveita o endereço digitado e descarta a assinatura do CRM antigo", () => {
    const corpo =
      "*Maria Clara:*\nhttps://maps.google.com/maps?q=-25.3527,-51.491\n\n" +
      "Rua João Keller, 470, Industrial, Guarapuava/PR";

    const loc = lerLocalizacao({ body: corpo });

    expect(loc.latitude).toBe(-25.3527);
    expect(loc.endereco).toBe("Rua João Keller, 470, Industrial, Guarapuava/PR");
    expect(loc.endereco).not.toMatch(/Maria Clara/);
  });

  /*
   * O que a Meta manda e o CRM descartava até 2026-08-31. O `dataJson` vence o
   * texto solto do corpo.
   */
  it("prefere o nome e o endereço do dataJson", () => {
    const loc = lerLocalizacao({
      body: `${URL_REAL}\nalgum texto solto`,
      dataJson: JSON.stringify({
        nome: "IBTECH Assistência",
        endereco: "Av. Constantino Nery, 100 - Manaus/AM"
      })
    });

    expect(loc.nome).toBe("IBTECH Assistência");
    expect(loc.endereco).toBe("Av. Constantino Nery, 100 - Manaus/AM");
  });

  it("não repete o nome no endereço", () => {
    const loc = lerLocalizacao({
      body: URL_REAL,
      dataJson: JSON.stringify({ nome: "Loja", endereco: "Loja" })
    });

    expect(loc.nome).toBe("Loja");
    expect(loc.endereco).toBeNull();
  });

  /*
   * dataJson corrompido não pode derrubar a leitura: o card cai nas
   * coordenadas, que é o comportamento de toda mensagem anterior.
   */
  it("sobrevive a dataJson corrompido", () => {
    const loc = lerLocalizacao({ body: URL_REAL, dataJson: "{isto não é json" });
    expect(loc.latitude).toBe(-3.0633544921875);
    expect(loc.nome).toBeNull();
  });

  /*
   * O reconhecimento é apertado de propósito: link encurtado ou de rota é uma
   * mensagem de texto com um link, e virar card afirmaria uma coordenada que
   * ninguém mandou.
   */
  it("NÃO reconhece link encurtado nem link de lugar", () => {
    expect(lerLocalizacao({ body: "https://maps.app.goo.gl/abc123" })).toBeNull();
    expect(
      lerLocalizacao({ body: "https://www.google.com/maps/place/Manaus" })
    ).toBeNull();
  });

  it("devolve null para texto comum, vazio e nulo", () => {
    expect(lerLocalizacao({ body: "bom dia, chego em 10 min" })).toBeNull();
    expect(lerLocalizacao({ body: "" })).toBeNull();
    expect(lerLocalizacao(null)).toBeNull();
    expect(lerLocalizacao({})).toBeNull();
  });

  it("recusa coordenada fora da faixa do planeta", () => {
    expect(
      lerLocalizacao({ body: "https://maps.google.com/maps?q=999,-59.9" })
    ).toBeNull();
    expect(
      lerLocalizacao({ body: "https://maps.google.com/maps?q=-3.06,999" })
    ).toBeNull();
  });

  it("lê coordenada inteira e positiva", () => {
    const loc = lerLocalizacao({ body: "https://maps.google.com/maps?q=10,20" });
    expect(loc.latitude).toBe(10);
    expect(loc.longitude).toBe(20);
  });

  it("aceita http e www", () => {
    expect(
      lerLocalizacao({ body: "http://www.maps.google.com/maps?q=-3.06,-59.93" })
    ).not.toBeNull();
  });

  /*
   * A localização quase nunca vem sozinha no balão do WhatsApp — e quando vem
   * com texto em volta, a URL continua sendo achada.
   */
  it("acha a URL no meio de um texto", () => {
    const loc = lerLocalizacao({
      body: `estamos aqui: ${URL_REAL} pode vir`
    });
    expect(loc.latitude).toBe(-3.0633544921875);
    expect(loc.endereco).toBe("estamos aqui: pode vir");
  });
});

describe("previaDaLocalizacao", () => {
  it("é a linha que a lista de atendimentos mostra", () => {
    expect(previaDaLocalizacao({ body: URL_REAL })).toBe("Localização");
  });

  it("usa o nome do local quando há", () => {
    expect(
      previaDaLocalizacao({
        body: URL_REAL,
        dataJson: JSON.stringify({ nome: "IBTECH" })
      })
    ).toBe("Localização: IBTECH");
  });

  it("devolve null para mensagem que não é localização", () => {
    expect(previaDaLocalizacao({ body: "oi" })).toBeNull();
  });
});
