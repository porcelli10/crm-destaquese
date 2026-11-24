import { CANAIS_DO_FUNIL, CANAL_LIGACAO, motivoDeParadaDaLigacao } from "../canalDeLigacao";
import { CANAIS_DA_CAMPANHA } from "../canaisDaCampanha";
import { passoAtravessaJanelaFechada } from "../statusDoFunil";

describe("canal de ligação do funil", () => {
  it("funil aceita ligação; campanha não", () => {
    expect(CANAIS_DO_FUNIL).toContain(CANAL_LIGACAO);
    expect(CANAIS_DA_CAMPANHA as readonly string[]).not.toContain(CANAL_LIGACAO);
  });
  it("motivo da parada pelo desfecho do agente", () => {
    expect(motivoDeParadaDaLigacao("remarcou")).toBe("ligação: remarcou");
    expect(motivoDeParadaDaLigacao("nao_ligar_mais")).toBe("ligação: pediu para não ligar");
    expect(motivoDeParadaDaLigacao("xyz")).toBe("ligação: atendida");
    expect(motivoDeParadaDaLigacao(undefined)).toBe("ligação: atendida");
  });
  it("a guarda da janela de 24h não vale para ligação", () => {
    expect(passoAtravessaJanelaFechada({ channel: CANAL_LIGACAO } as any)).toBe(true);
  });
});
