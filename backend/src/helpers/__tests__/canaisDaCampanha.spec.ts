import {
  alcancaContato,
  atrasoEmMs,
  ATRASO_MAXIMO_EM_MINUTOS,
  ehCanalDaCampanha,
  normalizarCanais,
  oQueFaltaNoCanal
} from "../canaisDaCampanha";

describe("normalizarCanais", () => {
  it("descarta canal que não existe", () => {
    const r = normalizarCanais([{ channel: "pombo" }, { channel: "sms" }]);

    expect(r.map(c => c.channel)).toEqual(["sms"]);
  });

  /*
   * O índice único recusaria o segundo, mas com erro de banco no meio da
   * gravação — e o que a pessoa quis dizer é claro.
   */
  it("canal repetido fica uma vez só, e vale o primeiro", () => {
    const r = normalizarCanais([
      { channel: "sms", message: "a" },
      { channel: "sms", message: "b" }
    ]);

    expect(r).toHaveLength(1);
    expect(r[0].message).toBe("a");
  });

  /*
   * Guardar uma ordem que contradiz o horário produziria uma tela em que o
   * segundo item sai antes do primeiro.
   */
  it("ordena pelo atraso e recalcula a posição", () => {
    const r = normalizarCanais([
      { channel: "email", delayMinutes: 120 },
      { channel: "whatsapp", delayMinutes: 0 },
      { channel: "sms", delayMinutes: 30 }
    ]);

    expect(r.map(c => c.channel)).toEqual(["whatsapp", "sms", "email"]);
    expect(r.map(c => c.position)).toEqual([0, 1, 2]);
  });

  it("atraso negativo, vazio ou ilegível vira zero", () => {
    const r = normalizarCanais([
      { channel: "whatsapp", delayMinutes: -5 },
      { channel: "sms", delayMinutes: "abc" },
      { channel: "email" }
    ]);

    expect(r.every(c => c.delayMinutes === 0)).toBe(true);
  });

  it("atraso absurdo é aparado no teto, não recusado", () => {
    const [c] = normalizarCanais([
      { channel: "sms", delayMinutes: 999999999 }
    ]);

    expect(c.delayMinutes).toBe(ATRASO_MAXIMO_EM_MINUTOS);
  });

  it("aceita a forma curta, só com os nomes", () => {
    expect(normalizarCanais(["sms", "email"]).map(c => c.channel)).toEqual([
      "sms",
      "email"
    ]);
  });

  it("entrada que não é lista vira lista vazia", () => {
    expect(normalizarCanais(null)).toEqual([]);
    expect(normalizarCanais("sms")).toEqual([]);
  });

  it("maiúscula não faz canal diferente", () => {
    expect(normalizarCanais([{ channel: "SMS" }])[0].channel).toBe("sms");
  });
});

describe("alcancaContato", () => {
  it("e-mail precisa de endereço; telefone não serve", () => {
    expect(alcancaContato("email", { number: "5511999999999" })).toBe(false);
    expect(alcancaContato("email", { email: "a@b.com" })).toBe(true);
  });

  it("whatsapp e sms precisam de número", () => {
    expect(alcancaContato("sms", { email: "a@b.com" })).toBe(false);
    expect(alcancaContato("whatsapp", { number: "5511999999999" })).toBe(true);
  });

  it("espaço em branco não conta como preenchido", () => {
    expect(alcancaContato("email", { email: "   " })).toBe(false);
  });
});

describe("oQueFaltaNoCanal", () => {
  const canal = (over: any) => ({
    channel: "sms",
    position: 0,
    delayMinutes: 0,
    ...over
  });

  it("o e-mail sem assunto não sai", () => {
    expect(
      oQueFaltaNoCanal(canal({ channel: "email", message: "oi" }))
    ).toMatch(/assunto/i);
  });

  it("o SMS sem texto não sai", () => {
    expect(oQueFaltaNoCanal(canal({ message: "" }))).toMatch(/texto/i);
  });

  /*
   * Campanha de marketing é a loja falando primeiro, com a janela de 24h
   * fechada. Aceitar texto livre deixaria montar uma campanha que a Meta
   * recusa contato a contato, com o erro aparecendo só no disparo.
   */
  it("o WhatsApp exige TEMPLATE, e texto livre não substitui", () => {
    expect(
      oQueFaltaNoCanal(canal({ channel: "whatsapp", message: "promoção!" }))
    ).toMatch(/template/i);

    expect(
      oQueFaltaNoCanal(
        canal({ channel: "whatsapp", templateName: "interesse" })
      )
    ).toBeNull();
  });

  it("canal completo não reclama", () => {
    expect(oQueFaltaNoCanal(canal({ message: "oi" }))).toBeNull();
    expect(
      oQueFaltaNoCanal(
        canal({ channel: "email", subject: "Oferta", message: "oi" })
      )
    ).toBeNull();
  });
});

describe("atrasoEmMs", () => {
  it("converte minutos em milissegundos", () => {
    expect(atrasoEmMs({ delayMinutes: 90 })).toBe(90 * 60 * 1000);
  });

  it("nulo é disparo imediato", () => {
    expect(atrasoEmMs({ delayMinutes: null })).toBe(0);
    expect(atrasoEmMs({})).toBe(0);
  });
});

describe("ehCanalDaCampanha", () => {
  it("aceita os três e recusa o resto", () => {
    expect(ehCanalDaCampanha("whatsapp")).toBe(true);
    expect(ehCanalDaCampanha("sms")).toBe(true);
    expect(ehCanalDaCampanha("email")).toBe(true);
    expect(ehCanalDaCampanha("telegram")).toBe(false);
    expect(ehCanalDaCampanha(undefined)).toBe(false);
  });
});

describe("normalizarCanais — mídia do cabeçalho", () => {
  it("o WhatsApp guarda o headerMediaId", () => {
    const [c] = normalizarCanais([
      { channel: "whatsapp", templateName: "promo", headerMediaId: "12" }
    ]);
    expect(c.headerMediaId).toBe(12);
  });

  it("id que não é inteiro positivo vira nulo", () => {
    for (const lixo of ["abc", -3, 0, 1.5, null, undefined, ""]) {
      const [c] = normalizarCanais([{ channel: "whatsapp", headerMediaId: lixo }]);
      expect(c.headerMediaId).toBeNull();
    }
  });

  it("SMS e e-mail nunca levam mídia de cabeçalho", () => {
    const canais = normalizarCanais([
      { channel: "sms", message: "oi", headerMediaId: 5 },
      { channel: "email", subject: "a", message: "b", headerMediaId: 5 }
    ]);
    expect(canais.every(c => c.headerMediaId === null)).toBe(true);
  });
});
