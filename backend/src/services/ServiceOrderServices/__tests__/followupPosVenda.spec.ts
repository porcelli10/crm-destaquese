import {
  parseFollowupConfig,
  DIAS_PADRAO
} from "../followupPosVenda";

describe("parseFollowupConfig", () => {
  it("sem nada, nasce desligado com dias padrão", () => {
    const c = parseFollowupConfig(undefined);
    expect(c.enabled).toBe(false);
    expect(c.dias).toBe(DIAS_PADRAO);
    expect(c.name).toBe("");
    expect(c.languageCode).toBe("pt_BR");
    expect(c.variables).toEqual([]);
  });

  it("enabled só vale COM nome de template", () => {
    expect(parseFollowupConfig(JSON.stringify({ enabled: true })).enabled).toBe(
      false
    );
    expect(
      parseFollowupConfig(JSON.stringify({ enabled: true, name: "pos_venda" }))
        .enabled
    ).toBe(true);
  });

  it("dias fora de 1..90 cai no padrão; dentro, é respeitado", () => {
    expect(parseFollowupConfig(JSON.stringify({ dias: 0 })).dias).toBe(
      DIAS_PADRAO
    );
    expect(parseFollowupConfig(JSON.stringify({ dias: 200 })).dias).toBe(
      DIAS_PADRAO
    );
    expect(parseFollowupConfig(JSON.stringify({ dias: 15 })).dias).toBe(15);
    expect(parseFollowupConfig(JSON.stringify({ dias: 3.9 })).dias).toBe(3);
  });

  it("variável desconhecida é descartada; conhecida fica", () => {
    const c = parseFollowupConfig(
      JSON.stringify({ variables: ["cliente", "inexistente", "numero"] })
    );
    expect(c.variables).toEqual(["cliente", "numero"]);
  });

  it("JSON quebrado vira o padrão", () => {
    expect(parseFollowupConfig("{ nao é json").dias).toBe(DIAS_PADRAO);
    expect(parseFollowupConfig("[]").enabled).toBe(false);
  });
});
