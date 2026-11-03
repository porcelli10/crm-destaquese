import {
  avisosValidos,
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
