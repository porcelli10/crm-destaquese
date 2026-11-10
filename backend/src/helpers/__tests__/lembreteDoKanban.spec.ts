import {
  lerDiasDoLembrete,
  montarConfigDoLembrete,
  DIAS_UTEIS,
  HORARIO_PADRAO,
  TEXTO_PADRAO
} from "../lembreteDoKanban";

describe("lerDiasDoLembrete", () => {
  it("lê o JSON guardado e mantém só os dias reconhecidos", () => {
    expect(lerDiasDoLembrete('["monday","friday"]')).toEqual([
      "monday",
      "friday"
    ]);
  });

  it("descarta dia inventado e deduplica", () => {
    expect(lerDiasDoLembrete('["monday","monday","feriado"]')).toEqual([
      "monday"
    ]);
  });

  it("JSON quebrado cai no padrão seg–sex, nunca em nenhum dia", () => {
    expect(lerDiasDoLembrete("{nao é json")).toEqual(DIAS_UTEIS);
  });

  it("lista vazia cai no padrão — senão o lembrete nunca dispararia", () => {
    expect(lerDiasDoLembrete("[]")).toEqual(DIAS_UTEIS);
    expect(lerDiasDoLembrete(null)).toEqual(DIAS_UTEIS);
    expect(lerDiasDoLembrete(undefined)).toEqual(DIAS_UTEIS);
  });

  it("aceita array já pronto, não só string", () => {
    expect(lerDiasDoLembrete(["saturday", "sunday"])).toEqual([
      "saturday",
      "sunday"
    ]);
  });
});

describe("montarConfigDoLembrete", () => {
  it("só 'enabled' liga", () => {
    expect(montarConfigDoLembrete({ ativo: "enabled" }).ativo).toBe(true);
    expect(montarConfigDoLembrete({ ativo: "disabled" }).ativo).toBe(false);
    expect(montarConfigDoLembrete({}).ativo).toBe(false);
  });

  it("horário e texto vazios caem no padrão", () => {
    const c = montarConfigDoLembrete({ ativo: "enabled" });
    expect(c.time).toBe(HORARIO_PADRAO);
    expect(c.texto).toBe(TEXTO_PADRAO);
    expect(c.weekdays).toEqual(DIAS_UTEIS);
  });

  it("usa os valores informados quando existem", () => {
    const c = montarConfigDoLembrete({
      ativo: "enabled",
      horario: "18:30",
      dias: '["monday","wednesday"]',
      texto: "Atualize antes de sair"
    });
    expect(c.time).toBe("18:30");
    expect(c.weekdays).toEqual(["monday", "wednesday"]);
    expect(c.texto).toBe("Atualize antes de sair");
  });

  it("texto só com espaços cai no padrão", () => {
    expect(montarConfigDoLembrete({ ativo: "enabled", texto: "   " }).texto).toBe(
      TEXTO_PADRAO
    );
  });
});

import {
  montarResumoDoKanban,
  lerLimiarDeDias,
  linhaDoItem,
  lerColunasIgnoradas,
  MAX_COLUNAS_NO_AVISO
} from "../lembreteDoKanban";

describe("montarResumoDoKanban", () => {
  const agora = Date.parse("2026-11-10T20:00:00-03:00");
  const dias = (n: number) => new Date(agora - n * 86400000);

  it("sem coluna parada devolve null", () => {
    expect(montarResumoDoKanban([], agora)).toBeNull();
    expect(
      montarResumoDoKanban([{ coluna: "X", total: 0, maisAntigoEm: dias(9), jaEstavam: 0 }], agora)
    ).toBeNull();
  });

  it("ordena pela quantidade e marca o que já estava", () => {
    const r = montarResumoDoKanban(
      [
        { coluna: "Vai sem agendar", total: 7, maisAntigoEm: dias(21), jaEstavam: 2 },
        { coluna: "Não compareceu", total: 16, maisAntigoEm: dias(56), jaEstavam: 16 },
        { coluna: "Recuperar orçamento", total: 3, maisAntigoEm: dias(11), jaEstavam: 0 }
      ],
      agora
    )!;
    expect(r.itens.map(i => i.coluna)).toEqual([
      "Não compareceu",
      "Vai sem agendar",
      "Recuperar orçamento"
    ]);
    expect(r.itens.map(i => i.jaEstava)).toEqual([true, true, false]);
    expect(r.mensagem).toMatch(/já estavam no aviso anterior/);
    expect(linhaDoItem(r.itens[0])).toBe(
      '16 cards em "Não compareceu" (o mais antigo há 56 dias), já estava no aviso anterior'
    );
    expect(linhaDoItem(r.itens[2])).toBe(
      '3 cards em "Recuperar orçamento" (o mais antigo há 11 dias)'
    );
  });

  it("sem nada do aviso anterior, não cobra repetição", () => {
    const r = montarResumoDoKanban(
      [{ coluna: "A", total: 1, maisAntigoEm: dias(1), jaEstavam: 0 }],
      agora
    )!;
    expect(r.mensagem).not.toMatch(/aviso anterior/);
    expect(linhaDoItem(r.itens[0])).toBe('1 card em "A" (o mais antigo há 1 dia)');
  });

  it("corta em MAX_COLUNAS_NO_AVISO e conta as outras", () => {
    const muitas = Array.from({ length: MAX_COLUNAS_NO_AVISO + 3 }, (_, i) => ({
      coluna: `C${i}`,
      total: i + 1,
      maisAntigoEm: dias(10),
      jaEstavam: 0
    }));
    const r = montarResumoDoKanban(muitas, agora)!;
    expect(r.itens).toHaveLength(MAX_COLUNAS_NO_AVISO);
    expect(r.outras).toBe(3);
  });
});

describe("lerLimiarDeDias", () => {
  it("aceita inteiro de 1 a 365; o resto vira 7", () => {
    expect(lerLimiarDeDias("10")).toBe(10);
    expect(lerLimiarDeDias(undefined)).toBe(7);
    expect(lerLimiarDeDias("0")).toBe(7);
    expect(lerLimiarDeDias("2.5")).toBe(7);
    expect(lerLimiarDeDias("abc")).toBe(7);
  });
});

describe("lerColunasIgnoradas", () => {
  it("lê o JSON de ids e descarta o que não é id", () => {
    expect(lerColunasIgnoradas("[3, \"7\", 3, -1, \"x\"]")).toEqual([3, 7]);
    expect(lerColunasIgnoradas("quebrado")).toEqual([]);
    expect(lerColunasIgnoradas(undefined)).toEqual([]);
  });
});
