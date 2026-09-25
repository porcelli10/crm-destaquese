import {
  janelaDoAlerta,
  prazoEmMinutos,
  prazoPorExtenso,
  PRAZO_MINIMO_MIN,
  PRAZO_MAXIMO_MIN
} from "../prazoDaColuna";

describe("prazoEmMinutos", () => {
  it("lê o formato novo, em minutos", () => {
    expect(prazoEmMinutos({ minutes: 120 })).toBe(120);
    expect(prazoEmMinutos({ minutes: "90" })).toBe(90);
  });

  /*
   * O formato antigo é o único que a tela sabia escrever até 2026-09-25.
   * Nenhuma automação da base usa o gatilho por tempo, mas deixar de ler
   * `days` quebraria em silêncio a primeira que alguém tivesse salvo.
   */
  it("lê o formato antigo, em dias", () => {
    expect(prazoEmMinutos({ days: 2 })).toBe(2880);
    expect(prazoEmMinutos({ days: "1" })).toBe(1440);
  });

  it("minutes vence days quando os dois existem", () => {
    expect(prazoEmMinutos({ minutes: 30, days: 5 })).toBe(30);
  });

  /*
   * Devolve null, e quem chama PULA a automação. Cair num padrão seria pior
   * do que não rodar: um "1" lido como um dia quando a pessoa quis um minuto
   * dispara o alerta no dia seguinte, e ninguém liga uma coisa à outra.
   */
  it("recusa o que não dá para usar", () => {
    expect(prazoEmMinutos(undefined)).toBeNull();
    expect(prazoEmMinutos({})).toBeNull();
    expect(prazoEmMinutos({ minutes: "" })).toBeNull();
    expect(prazoEmMinutos({ minutes: "abc" })).toBeNull();
    expect(prazoEmMinutos({ days: null })).toBeNull();
  });

  it("recusa abaixo do mínimo — o job passa de 5 em 5 minutos", () => {
    expect(prazoEmMinutos({ minutes: PRAZO_MINIMO_MIN })).toBe(PRAZO_MINIMO_MIN);
    expect(prazoEmMinutos({ minutes: PRAZO_MINIMO_MIN - 1 })).toBeNull();
    expect(prazoEmMinutos({ minutes: 0 })).toBeNull();
    expect(prazoEmMinutos({ minutes: -60 })).toBeNull();
  });

  it("recusa acima de um ano — é engano de digitação, não regra", () => {
    expect(prazoEmMinutos({ minutes: PRAZO_MAXIMO_MIN })).toBe(PRAZO_MAXIMO_MIN);
    expect(prazoEmMinutos({ minutes: PRAZO_MAXIMO_MIN + 1 })).toBeNull();
    expect(prazoEmMinutos({ days: 9999 })).toBeNull();
  });
});

describe("janelaDoAlerta", () => {
  const agora = new Date("2026-09-25T18:00:00.000Z");

  /*
   * A regra que mantém o passivo quieto, e o motivo de ela existir: 13.953 dos
   * 15.090 cards em coluna estão lá há mais de 24h. Sem a janela, ligar
   * "alertar com 2h" dispararia centenas de popups de uma vez.
   */
  it("alerta quem estourou DEPOIS de a regra passar a valer", () => {
    const valeDesde = new Date("2026-09-25T17:00:00.000Z");
    const { entrouAte, entrouDepoisDe } = janelaDoAlerta(120, valeDesde, agora);

    // estourou já: entrou até 2h atrás
    expect(entrouAte.toISOString()).toBe("2026-09-25T16:00:00.000Z");
    // ...mas não antes de (17:00 - 2h): quem entrou antes disso já tinha
    // estourado quando a regra nasceu
    expect(entrouDepoisDe.toISOString()).toBe("2026-09-25T15:00:00.000Z");
  });

  const dentroDaJanela = (entrou: string, prazo: number, desde: string) => {
    const { entrouAte, entrouDepoisDe } = janelaDoAlerta(
      prazo,
      new Date(desde),
      agora
    );
    const e = new Date(entrou);
    return e <= entrouAte && e >= entrouDepoisDe;
  };

  it("o card que entrou ANTES e já tinha estourado fica de fora", () => {
    // regra criada às 17:00, prazo 2h; card entrou às 10:00 (estourou às 12:00)
    expect(dentroDaJanela("2026-09-25T10:00:00.000Z", 120, "2026-09-25T17:00:00.000Z")).toBe(
      false
    );
  });

  it("o card que ainda estava dentro do prazo alerta ao completá-lo", () => {
    // regra às 17:00, prazo 2h; card entrou às 15:30 → estoura 17:30, depois
    // de a regra valer, e antes de agora (18:00)
    expect(dentroDaJanela("2026-09-25T15:30:00.000Z", 120, "2026-09-25T17:00:00.000Z")).toBe(
      true
    );
  });

  it("o card que ainda NÃO estourou fica de fora", () => {
    // entrou às 17:30 → estoura 19:30, ainda não
    expect(dentroDaJanela("2026-09-25T17:30:00.000Z", 120, "2026-09-25T17:00:00.000Z")).toBe(
      false
    );
  });

  it("o card que estoura exatamente agora entra", () => {
    // entrou às 16:00, prazo 2h → estoura 18:00 = agora
    expect(dentroDaJanela("2026-09-25T16:00:00.000Z", 120, "2026-09-25T17:00:00.000Z")).toBe(
      true
    );
  });

  it("regra antiga alcança tudo o que estourou desde que ela vale", () => {
    // a mesma regra, valendo desde ontem: o card das 10:00 agora entra
    expect(dentroDaJanela("2026-09-25T10:00:00.000Z", 120, "2026-09-24T00:00:00.000Z")).toBe(
      true
    );
  });
});

describe("prazoPorExtenso", () => {
  /*
   * A frase vai para o alerta que alguém lê no meio de um atendimento: "2
   * horas", não "120 minutos". Ninguém converte de cabeça.
   */
  it("escreve na unidade que a pessoa usaria", () => {
    expect(prazoPorExtenso(5)).toBe("5 min");
    expect(prazoPorExtenso(59)).toBe("59 min");
    expect(prazoPorExtenso(60)).toBe("1 hora");
    expect(prazoPorExtenso(120)).toBe("2 horas");
    expect(prazoPorExtenso(1440)).toBe("1 dia");
    expect(prazoPorExtenso(2880)).toBe("2 dias");
  });

  it("o que não fecha em hora sai como 1h30", () => {
    expect(prazoPorExtenso(90)).toBe("1h30");
    expect(prazoPorExtenso(125)).toBe("2h05");
  });
});
