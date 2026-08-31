import {
  assuntoDoAniversario,
  ehAniversarioHoje,
  hojeNaLoja,
  idadeQueFaz,
  jaFelicitouEsteAno,
  lerCanaisDoAniversario,
  lerModeloDeAniversario,
  MENSAGEM_PADRAO_ANIVERSARIO,
  renderizarAniversario
} from "../aniversario";

/** 12:00 UTC = 09:00 no Brasil. */
const EM_MAIO = new Date("2026-05-01T12:00:00Z");

describe("o dia é o da LOJA, não o do servidor", () => {
  /*
   * O container roda em UTC. Entre 21:00 e a meia-noite do Brasil o UTC já
   * está no dia seguinte, e sem esta correção a felicitação sairia na véspera,
   * todo ano. Mesma armadilha que derrubou a primeira versão da régua.
   */
  it("às 23:30 do Brasil ainda é o dia anterior", () => {
    // 02:30 UTC do dia 2 = 23:30 do dia 1 no Brasil.
    expect(hojeNaLoja(new Date("2026-05-02T02:30:00Z"))).toEqual([2026, 5, 1]);
  });

  it("às 00:30 do Brasil já virou o dia", () => {
    // 03:30 UTC do dia 2 = 00:30 do dia 2 no Brasil.
    expect(hojeNaLoja(new Date("2026-05-02T03:30:00Z"))).toEqual([2026, 5, 2]);
  });

  it("não felicita na véspera", () => {
    // 1º de maio às 23:30 do Brasil: quem faz aniversário no dia 2 ainda não.
    const vespera = new Date("2026-05-02T02:30:00Z");

    expect(ehAniversarioHoje("1990-05-02", vespera)).toBe(false);
    expect(ehAniversarioHoje("1990-05-01", vespera)).toBe(true);
  });
});

describe("quem é aniversariante", () => {
  it("casa dia e mês, ignorando o ano", () => {
    expect(ehAniversarioHoje("1990-05-01", EM_MAIO)).toBe(true);
    expect(ehAniversarioHoje("2005-05-01", EM_MAIO)).toBe(true);
  });

  it("não casa outro dia nem outro mês", () => {
    expect(ehAniversarioHoje("1990-05-02", EM_MAIO)).toBe(false);
    expect(ehAniversarioHoje("1990-06-01", EM_MAIO)).toBe(false);
  });

  it("data vazia ou ilegível não é aniversário", () => {
    expect(ehAniversarioHoje(null, EM_MAIO)).toBe(false);
    expect(ehAniversarioHoje("01/05/1990", EM_MAIO)).toBe(false);
  });

  /*
   * Sem isto, quem nasceu em 29/02 seria felicitado uma vez a cada quatro anos
   * — que é exatamente a piada que essas pessoas ouvem a vida toda.
   */
  describe("29 de fevereiro", () => {
    it("em ano bissexto, é no dia 29", () => {
      // 2028 é bissexto.
      const em29 = new Date("2028-02-29T12:00:00Z");
      expect(ehAniversarioHoje("2000-02-29", em29)).toBe(true);
    });

    it("em ano comum, cai no dia 28", () => {
      const em28 = new Date("2026-02-28T12:00:00Z");
      expect(ehAniversarioHoje("2000-02-29", em28)).toBe(true);
    });

    it("em ano bissexto NÃO antecipa para o 28", () => {
      // Senão a pessoa seria felicitada dois dias seguidos.
      const em28Bissexto = new Date("2028-02-28T12:00:00Z");
      expect(ehAniversarioHoje("2000-02-29", em28Bissexto)).toBe(false);
    });

    it("2100 não é bissexto (regra do século)", () => {
      const em28 = new Date("2100-02-28T12:00:00Z");
      expect(ehAniversarioHoje("2000-02-29", em28)).toBe(true);
    });
  });
});

describe("não felicitar duas vezes", () => {
  it("já felicitado neste ano não recebe de novo", () => {
    expect(jaFelicitouEsteAno(new Date("2026-05-01T12:00:00Z"), EM_MAIO)).toBe(true);
  });

  it("felicitado no ano passado recebe este ano", () => {
    expect(jaFelicitouEsteAno(new Date("2025-05-01T12:00:00Z"), EM_MAIO)).toBe(false);
  });

  it("nunca felicitado recebe", () => {
    expect(jaFelicitouEsteAno(null, EM_MAIO)).toBe(false);
  });

  it("carimbo ilegível não bloqueia a felicitação para sempre", () => {
    expect(jaFelicitouEsteAno("nao é data" as any, EM_MAIO)).toBe(false);
  });
});

describe("a idade", () => {
  it("conta os anos", () => {
    expect(idadeQueFaz("1990-05-01", EM_MAIO)).toBe("36");
  });

  /*
   * "1900" é o que se digita quando não se sabe o ano. Uma frase dizendo
   * "fazendo 126 anos" é pior do que uma frase sem idade.
   */
  it("ano de palpite vira vazio, não um número absurdo", () => {
    expect(idadeQueFaz("1899-05-01", EM_MAIO)).toBe("");
    expect(idadeQueFaz("2030-05-01", EM_MAIO)).toBe("");
  });

  it("sem data, vazio", () => {
    expect(idadeQueFaz(null, EM_MAIO)).toBe("");
  });
});

describe("o texto", () => {
  it("troca as variáveis", () => {
    const t = renderizarAniversario(
      "Parabens {{primeiroNome}}, {{idade}} anos! - {{empresa}}",
      {
        clienteNome: "Maria Silva Souza",
        empresaNome: "Otica Ipes",
        nascimento: "1990-05-01",
        hoje: EM_MAIO
      }
    );

    expect(t).toBe("Parabens Maria, 36 anos! - Otica Ipes");
  });

  /*
   * A idade sai vazia quando o ano não é conhecido, e aí sobraria "fazendo
   * anos" com espaço duplo no meio. Colapsar depois é mais simples do que
   * pedir à loja um texto que funcione com e sem a variável.
   */
  it("sem idade, não sobra espaço duplo", () => {
    const t = renderizarAniversario("Parabens {{primeiroNome}}, {{idade}} tudo bem?", {
      clienteNome: "Joao",
      nascimento: null,
      hoje: EM_MAIO
    });

    expect(t).toBe("Parabens Joao, tudo bem?");
    expect(t).not.toMatch(/ {2}/);
  });

  it("marcador desconhecido fica como está", () => {
    // Apagá-lo deixaria uma frase que parece pronta e não está.
    const t = renderizarAniversario("Oi {{primeiroNome}}, {{cupom}}", {
      clienteNome: "Ana",
      hoje: EM_MAIO
    });

    expect(t).toContain("{{cupom}}");
  });

  it("texto em branco cai no padrão", () => {
    expect(lerModeloDeAniversario("")).toBe(MENSAGEM_PADRAO_ANIVERSARIO);
    expect(lerModeloDeAniversario(null)).toBe(MENSAGEM_PADRAO_ANIVERSARIO);
  });

  /*
   * O padrão sai também por SMS, e um único caractere fora do GSM-03.38 derruba
   * o segmento de 160 para 70 — dobrando a conta de TODAS as lojas, já que este
   * é o texto que elas herdam. Este teste quebra se alguém acentuar o padrão.
   */
  it("o padrão não tem acento, e isso é dinheiro", () => {
    expect(MENSAGEM_PADRAO_ANIVERSARIO).not.toMatch(/[À-ÿ]/);
  });

  it("o padrão não promete desconto que a loja não escolheu dar", () => {
    expect(MENSAGEM_PADRAO_ANIVERSARIO).not.toMatch(/desconto|cupom|%|brinde/i);
  });
});

describe("o assunto do e-mail", () => {
  it("leva o nome da loja", () => {
    expect(assuntoDoAniversario("Otica Ipes")).toBe("Feliz aniversario! | Otica Ipes");
  });

  it("sem nome da loja, não sobra separador solto", () => {
    expect(assuntoDoAniversario("")).toBe("Feliz aniversario!");
    expect(assuntoDoAniversario(null)).toBe("Feliz aniversario!");
  });
});

describe("os canais", () => {
  /*
   * Só WhatsApp por padrão: é onde a loja fala com o cliente todo dia. O
   * e-mail fica fora por medida (9 dos 95.987 contatos têm endereço) e o SMS
   * porque ninguém quer pagar segmento para dar parabéns.
   */
  it("o padrão é só WhatsApp", () => {
    expect(lerCanaisDoAniversario(null)).toEqual({ whatsapp: true });
  });

  it("lê o que foi gravado", () => {
    expect(
      lerCanaisDoAniversario(JSON.stringify({ email: true, sms: true }))
    ).toEqual({ email: true, whatsapp: false, sms: true });
  });

  it("JSON quebrado cai no padrão em vez de derrubar o job", () => {
    // O valor mora em `Settings`, que é TEXT: um dia alguém edita pelo banco.
    expect(lerCanaisDoAniversario("{isto nao e json")).toEqual({ whatsapp: true });
  });
});
