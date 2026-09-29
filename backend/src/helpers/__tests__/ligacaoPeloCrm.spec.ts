import {
  aparelhoDoAtendente,
  dataEHoraDoBrasil,
  deveAplicarStatusDaLigacao,
  duracaoLegivel,
  instanteDoBrasil,
  mesmoNumero,
  numeroDoProvedor,
  numeroParaDiscagem,
  paraDiscagemNacional,
  statusDaFase
} from "../ligacaoPeloCrm";

describe("aparelhoDoAtendente — ramal OU celular", () => {
  it("undefined não mexe no gravado; vazio tira", () => {
    expect(aparelhoDoAtendente(undefined)).toBeUndefined();
    expect(aparelhoDoAtendente("")).toBeNull();
    expect(aparelhoDoAtendente(null)).toBeNull();
  });

  it("ramal fica como veio", () => {
    expect(aparelhoDoAtendente("1001")).toBe("1001");
    expect(aparelhoDoAtendente(" 22 ")).toBe("22");
  });

  it("celular com máscara vira 55 + DDD, com o 9º dígito", () => {
    expect(aparelhoDoAtendente("(11) 91234-5678")).toBe("5511912345678");
    expect(aparelhoDoAtendente("92 8123-4567")).toBe("5592981234567");
  });

  it("recusa telefone sem DDD — o provedor chamaria outra pessoa", () => {
    expect(aparelhoDoAtendente("91234-5678")).toBe(false);
  });
});

describe("paraDiscagemNacional — o formato do exemplo do click2call", () => {
  it("55 + DDD vira 0 + DDD", () => {
    expect(paraDiscagemNacional("5511999999999")).toBe("011999999999");
    expect(paraDiscagemNacional("551133334444")).toBe("01133334444");
  });

  it("ramal passa intacto", () => {
    expect(paraDiscagemNacional("1001")).toBe("1001");
  });
});

describe("mesmoNumero", () => {
  it("casa com ou sem 55, com ou sem 0", () => {
    expect(mesmoNumero("5521985699899", "021985699899")).toBe(true);
    expect(mesmoNumero("5521985699899", "5521985699000")).toBe(false);
  });

  it("ramal compara inteiro", () => {
    expect(mesmoNumero("1001", "1001")).toBe(true);
    expect(mesmoNumero("1001", "21001")).toBe(false);
  });
});

describe("numeroParaDiscagem", () => {
  it("só dígitos, com 55", () => {
    expect(numeroParaDiscagem("+55 (11) 91565-6962")).toBe("5511915656962");
  });
});

describe("horário do Brasil — o container roda em UTC", () => {
  it("formata a data e a hora do Brasil", () => {
    expect(dataEHoraDoBrasil(new Date("2026-09-30T02:30:05Z"))).toEqual({
      dia: "2026-09-29",
      hora: "23:30:05"
    });
  });

  it("lê o calldate do NextBilling como horário do Brasil", () => {
    expect(instanteDoBrasil("2026-09-29 23:30:05")?.toISOString()).toBe(
      "2026-09-30T02:30:05.000Z"
    );
    expect(instanteDoBrasil("lixo")).toBeNull();
  });
});

describe("numeroDoProvedor", () => {
  it("aceita vírgula decimal e não inventa zero", () => {
    expect(numeroDoProvedor("0,30000")).toBe(0.3);
    expect(numeroDoProvedor("1.234,50")).toBe(1234.5);
    expect(numeroDoProvedor("10")).toBe(10);
    expect(numeroDoProvedor("")).toBeNull();
  });
});

describe("deveAplicarStatusDaLigacao", () => {
  it("avança, e final é terminal", () => {
    expect(deveAplicarStatusDaLigacao("chamando", "encerrada")).toBe(true);
    expect(deveAplicarStatusDaLigacao("atendida", "chamando")).toBe(false);
    expect(deveAplicarStatusDaLigacao("encerrada", "atendida")).toBe(false);
    expect(deveAplicarStatusDaLigacao("nao_atendida", "encerrada")).toBe(false);
  });
});

describe("statusDaFase", () => {
  it("fim com conversa é encerrada; sem, não atendida", () => {
    expect(statusDaFase("fim", true)).toBe("encerrada");
    expect(statusDaFase("fim", false)).toBe("nao_atendida");
  });
});

describe("duracaoLegivel", () => {
  it("formata e não inventa zero", () => {
    expect(duracaoLegivel(192)).toBe("3min12");
    expect(duracaoLegivel(45)).toBe("45s");
    expect(duracaoLegivel(0)).toBeNull();
  });
});
