import {
  celularParaContato,
  avisosValidos,
  decisaoDoAtraso,
  equipamentoDaOs,
  instanteDoGestaoClick,
  mexidaHaPouco,
  primeiroNome,
  renderizarAviso,
  variaveisDaOs
} from "../avisoDeSituacaoGestaoClick";

describe("avisosValidos", () => {
  it("sem config nada avisa", () => {
    expect(avisosValidos(null)).toEqual([]);
    expect(avisosValidos({ precos: true })).toEqual([]);
  });

  it("descarta aviso sem situação ou sem mensagem", () => {
    const r = avisosValidos({
      avisos: [
        { situacaoId: "4178585", mensagem: "pronto" },
        { situacaoId: "", mensagem: "x" },
        { situacaoId: "1", mensagem: "  " }
      ]
    });
    expect(r).toEqual([{ situacaoId: "4178585", mensagem: "pronto", template: undefined }]);
  });

  it("template só vale com nome; idioma padrão pt_BR", () => {
    const [a] = avisosValidos({
      avisos: [{ situacaoId: 1, mensagem: "m", template: { nome: "aparelho_pronto", variaveis: ["cliente"] } }]
    });
    expect(a.template).toEqual({ nome: "aparelho_pronto", idioma: "pt_BR", variaveis: ["cliente"] });
  });

  it("lê o atraso (pós-venda); sem atraso o campo nem aparece", () => {
    const [semAtraso] = avisosValidos({ avisos: [{ situacaoId: "1", mensagem: "m" }] });
    expect(semAtraso).not.toHaveProperty("atrasoHoras");

    const [porHoras] = avisosValidos({ avisos: [{ situacaoId: "1", mensagem: "m", atrasoHoras: 6 }] });
    expect(porHoras.atrasoHoras).toBe(6);

    // "1 dia depois" é o pedido do Rei do Celular — dias viram horas.
    const [porDias] = avisosValidos({ avisos: [{ situacaoId: "1", mensagem: "m", atrasoDias: 1 }] });
    expect(porDias.atrasoHoras).toBe(24);

    const [lixo] = avisosValidos({ avisos: [{ situacaoId: "1", mensagem: "m", atrasoHoras: "x" }] });
    expect(lixo).not.toHaveProperty("atrasoHoras");
  });
});

describe("decisaoDoAtraso", () => {
  const HORA = 3600_000;
  // "2026-11-03 13:58:56" BRT = 16:58:56Z — a retirada da O.S.
  const retirada = Date.parse("2026-11-03T16:58:56Z");
  const data = "2026-11-03 13:58:56";
  const atraso = 24 * HORA; // 1 dia

  it("antes da hora, aguarda (não resolve a O.S. ainda)", () => {
    expect(decisaoDoAtraso(data, atraso, retirada + 2 * HORA)).toBe("aguardar");
  });

  it("passou do atraso e dentro da folga de 6h: envia", () => {
    expect(decisaoDoAtraso(data, atraso, retirada + atraso + HORA)).toBe("enviar");
  });

  it("passou do atraso há mais que a folga: tarde demais, não envia", () => {
    expect(decisaoDoAtraso(data, atraso, retirada + atraso + 7 * HORA)).toBe("tarde");
  });

  it("sem data legível vira sem_data", () => {
    expect(decisaoDoAtraso("", atraso, retirada)).toBe("sem_data");
  });
});

describe("instanteDoGestaoClick", () => {
  it("lê a data como hora de Brasília", () => {
    expect(instanteDoGestaoClick("2026-11-03 13:58:56")).toBe(Date.parse("2026-11-03T16:58:56Z"));
  });

  it("lixo vira null", () => {
    expect(instanteDoGestaoClick("")).toBeNull();
    expect(instanteDoGestaoClick("03/11/2026")).toBeNull();
  });
});

describe("mexidaHaPouco", () => {
  const agora = Date.parse("2026-11-03T17:21:00Z"); // 14:21 BRT

  it("mexida há 22 min avisa", () => {
    expect(mexidaHaPouco({ modificado_em: "2026-11-03 13:58:56" }, agora)).toBe(true);
  });

  it("parada há dias não avisa (a O.S. de setembro em 'Aparelho Pronto')", () => {
    expect(mexidaHaPouco({ modificado_em: "2026-10-26 16:29:06" }, agora)).toBe(false);
  });

  it("sem data não avisa", () => {
    expect(mexidaHaPouco({}, agora)).toBe(false);
  });
});

describe("variáveis e texto", () => {
  const os = {
    codigo: "19960",
    nome_cliente: "KAUÃ SODRÉ DE JESUS",
    valor_total: "390.00",
    equipamentos: [{ equipamento: { equipamento: "Celular", marca: "Samsung", modelo: "A03 core" } }]
  };

  it("primeiro nome com a caixa certa", () => {
    expect(primeiroNome("KAUÃ SODRÉ DE JESUS")).toBe("Kauã");
    expect(primeiroNome("")).toBe("");
  });

  it("equipamento é marca + modelo; sem eles, o tipo", () => {
    expect(equipamentoDaOs(os)).toBe("Samsung A03 core");
    expect(equipamentoDaOs({ equipamentos: [{ equipamento: { equipamento: "Tablet" } }] })).toBe("Tablet");
    expect(equipamentoDaOs({})).toBe("aparelho");
  });

  it("monta a mensagem", () => {
    const vars = variaveisDaOs(os, "https://x/y");
    expect(
      renderizarAviso("Olá, {{cliente}}! Seu {{equipamento}} (O.S. {{numero}}) está pronto. Total {{total}}.", vars)
    ).toBe("Olá, Kauã! Seu Samsung A03 core (O.S. 19960) está pronto. Total R$ 390,00.");
  });

  it("variável vazia some sem deixar buraco", () => {
    const vars = variaveisDaOs({ ...os, nome_cliente: "" }, null);
    expect(renderizarAviso("Olá, {{cliente}}! Pronto.", vars)).toBe("Olá! Pronto.");
  });
});

describe("celularParaContato", () => {
  it("celular com ou sem máscara/55 vira 55DD9…", () => {
    expect(celularParaContato("(11)99521-9399")).toBe("5511995219399");
    expect(celularParaContato("5511995219399")).toBe("5511995219399");
  });
  it("fixo, curto ou vazio: null", () => {
    expect(celularParaContato("(11)4744-7713")).toBeNull();
    expect(celularParaContato("99521-9399")).toBeNull();
    expect(celularParaContato("")).toBeNull();
    expect(celularParaContato("(00)99521-9399")).toBeNull();
  });
});

describe("avisosValidos — tag", () => {
  it("guarda a tag aparada; vazia ou ausente some do aviso", () => {
    const [a, b, c] = avisosValidos({
      avisos: [
        { situacaoId: "1", mensagem: "x", tag: "  Pós Venda " },
        { situacaoId: "2", mensagem: "y", tag: "   " },
        { situacaoId: "3", mensagem: "z" }
      ]
    });
    expect(a.tag).toBe("Pós Venda");
    expect(b).not.toHaveProperty("tag");
    expect(c).not.toHaveProperty("tag");
  });
});
