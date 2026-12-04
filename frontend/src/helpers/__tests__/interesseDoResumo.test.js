import { interesseDoResumo, resumoTemAnalise } from "../interesseDoResumo";

describe("interesseDoResumo", () => {
  it("lê nível e motivo", () => {
    const t = "Cliente: Ana\nInteresse do cliente: Baixo — proposta enviada há 3 dias, sem retorno.\nPróximo passo: ligar";
    expect(interesseDoResumo(t)).toEqual({
      nivel: "baixo",
      rotulo: "Baixo",
      motivo: "proposta enviada há 3 dias, sem retorno."
    });
  });

  it("aceita Médio com e sem acento, e hífen no lugar do travessão", () => {
    expect(interesseDoResumo("Interesse do cliente: Médio - pediu prazo")).toMatchObject({ nivel: "medio", motivo: "pediu prazo" });
    expect(interesseDoResumo("interesse do cliente: medio")).toMatchObject({ nivel: "medio", motivo: "" });
  });

  it("resumo antigo (sem a linha) ou fora do formato não tem selo", () => {
    expect(interesseDoResumo("Cliente: Ana\nPróximo passo: ligar")).toBeNull();
    expect(interesseDoResumo("Interesse do cliente: talvez")).toBeNull();
    expect(resumoTemAnalise("Cliente: Ana")).toBe(false);
    expect(resumoTemAnalise("Interesse do cliente: Alto — fechou")).toBe(true);
  });
});
