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
