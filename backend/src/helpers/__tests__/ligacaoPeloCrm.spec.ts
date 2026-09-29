import {
  celularDoAtendente,
  deveAplicarStatusDaLigacao,
  faseDoAviso,
  idDoAviso,
  dataParaDirectcall,
  duracaoLegivel,
  numeroParaDirectcall
} from "../ligacaoPeloCrm";

describe("celularDoAtendente", () => {
  it("undefined não mexe no gravado", () => {
    expect(celularDoAtendente(undefined)).toBeUndefined();
  });

  it("vazio tira o celular", () => {
    expect(celularDoAtendente("")).toBeNull();
    expect(celularDoAtendente(null)).toBeNull();
  });

  it("aceita com máscara e sem 55, e acrescenta o 9º dígito", () => {
    expect(celularDoAtendente("(11) 91234-5678")).toBe("5511912345678");
    expect(celularDoAtendente("92 8123-4567")).toBe("5592981234567");
  });

  it("recusa número sem DDD — a Directcall chamaria outra pessoa", () => {
    expect(celularDoAtendente("91234-5678")).toBe(false);
    expect(celularDoAtendente("123")).toBe(false);
  });
});

describe("numeroParaDirectcall", () => {
  it("só dígitos, com 55", () => {
    expect(numeroParaDirectcall("+55 (11) 91565-6962")).toBe("5511915656962");
  });
});

describe("deveAplicarStatusDaLigacao", () => {
  it("avança", () => {
    expect(deveAplicarStatusDaLigacao("iniciando", "chamando")).toBe(true);
    expect(deveAplicarStatusDaLigacao("chamando", "atendida")).toBe(true);
    expect(deveAplicarStatusDaLigacao("atendida", "encerrada")).toBe(true);
  });

  it("aviso atrasado não desfaz 'atendida'", () => {
    expect(deveAplicarStatusDaLigacao("atendida", "chamando")).toBe(false);
  });

  it("final é terminal — reenvio da Directcall não reabre", () => {
    expect(deveAplicarStatusDaLigacao("encerrada", "atendida")).toBe(false);
    expect(deveAplicarStatusDaLigacao("falhou", "encerrada")).toBe(false);
    expect(deveAplicarStatusDaLigacao("nao_atendida", "encerrada")).toBe(false);
  });
});

describe("faseDoAviso", () => {
  it("o atendente atender o próprio celular ainda não é conversa", () => {
    expect(
      faseDoAviso({ "origem-status": "ANSWERED", "destino-status": "CREATED" })
    ).toBe("chamando");
  });

  it("o cliente atender é 'atendida'", () => {
    expect(
      faseDoAviso({ "origem-status": "ANSWERED", "destino-status": "ANSWERED" })
    ).toBe("atendida");
  });

  it("qualquer perna destruída encerra", () => {
    expect(faseDoAviso({ "origem-status": "DESTROYED" })).toBe("fim");
    expect(
      faseDoAviso({ "origem-status": "ANSWERED", "destino-status": "DESTROYED" })
    ).toBe("fim");
  });
});

describe("idDoAviso", () => {
  it("aceita callerid e uuid-origem", () => {
    expect(idDoAviso({ callerid: "abc" })).toBe("abc");
    expect(idDoAviso({ "uuid-origem": "xyz" })).toBe("xyz");
    expect(idDoAviso({})).toBe("");
  });
});

describe("dataParaDirectcall", () => {
  it("usa o horário do Brasil, não o do container (UTC)", () => {
    // 02:30 UTC do dia 30 = 23:30 do dia 29 no Brasil
    expect(dataParaDirectcall(new Date("2026-09-30T02:30:05Z"))).toBe(
      "20260929233005"
    );
  });
});

describe("duracaoLegivel", () => {
  it("formata e não inventa zero", () => {
    expect(duracaoLegivel(192)).toBe("3min12");
    expect(duracaoLegivel(45)).toBe("45s");
    expect(duracaoLegivel(0)).toBeNull();
    expect(duracaoLegivel(null)).toBeNull();
  });
});
