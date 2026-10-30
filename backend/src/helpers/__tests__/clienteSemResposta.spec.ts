import {
  ehSoConfirmacao,
  falasPedemResposta,
  minutosDoGatilho
} from "../clienteSemResposta";

describe("ehSoConfirmacao", () => {
  it.each([
    "ok",
    "Ok!",
    "okk",
    "Obrigado",
    "obrigada!!",
    "muito obrigado",
    "blz",
    "Beleza",
    "valeu",
    "tá bom",
    "Certo.",
    "👍",
    "🙏🙏",
    "ok 👍",
    "vou ver",
    "Vou pensar",
    "te falo depois",
    "depois te aviso"
  ])("'%s' não pede resposta", texto => {
    expect(ehSoConfirmacao(texto)).toBe(true);
  });

  it.each([
    "Tem desconto no pagamento à vista?",
    "Pode fazer o serviço",
    "Fica pronta que dia?",
    "ok, e quanto fica no cartão?",
    "obrigado, pode fazer",
    "75819546253"
  ])("'%s' pede resposta", texto => {
    expect(ehSoConfirmacao(texto)).toBe(false);
  });

  it("vazio não é confirmação (é mídia)", () => {
    expect(ehSoConfirmacao("")).toBe(false);
    expect(ehSoConfirmacao(null)).toBe(false);
  });
});

describe("falasPedemResposta", () => {
  it("basta uma fala de verdade entre confirmações", () => {
    expect(
      falasPedemResposta([{ body: "ok" }, { body: "Tem desconto à vista?" }])
    ).toBe(true);
  });

  it("só confirmações não pedem", () => {
    expect(falasPedemResposta([{ body: "ok" }, { body: "obrigado" }])).toBe(false);
  });

  it("áudio sem texto pede — pode ser a pergunta inteira", () => {
    expect(falasPedemResposta([{ body: "", mediaType: "audio" }])).toBe(true);
  });

  it("lista vazia não pede", () => {
    expect(falasPedemResposta([])).toBe(false);
  });
});

describe("minutosDoGatilho", () => {
  it("aceita de 1 minuto a uma semana", () => {
    expect(minutosDoGatilho({ minutes: 10 })).toBe(10);
    expect(minutosDoGatilho({ minutes: 1 })).toBe(1);
    expect(minutosDoGatilho({ minutes: 10080 })).toBe(10080);
  });

  it("recusa fora da faixa e lixo", () => {
    expect(minutosDoGatilho({ minutes: 0 })).toBeNull();
    expect(minutosDoGatilho({ minutes: 10081 })).toBeNull();
    expect(minutosDoGatilho({ minutes: "abc" })).toBeNull();
    expect(minutosDoGatilho({})).toBeNull();
  });
});
