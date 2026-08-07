import { contarSms } from "../smsSegments";

const repetir = (n: number, ch = "a") => ch.repeat(n);

describe("contarSms — alfabeto", () => {
  it("texto sem acento fica em GSM-7", () => {
    const r = contarSms("Promocao valida ate amanha. Responda SAIR para nao receber.");
    expect(r.alfabeto).toBe("gsm");
    expect(r.segmentos).toBe(1);
  });

  it("um unico caractere fora do GSM joga a MENSAGEM INTEIRA para unicode", () => {
    const r = contarSms("Promoção");
    expect(r.alfabeto).toBe("unicode");
    expect(r.forcaramUnicode).toContain("ç");
    expect(r.forcaramUnicode).toContain("ã");
  });

  it("os acentos que o GSM aceita nao viram unicode", () => {
    // à, é, ü, ñ, ö estão no alfabeto básico do GSM-03.38; á, ã, ç não estão.
    const r = contarSms("à é ü ñ ö");
    expect(r.alfabeto).toBe("gsm");
  });

  it("emoji conta como UM caractere, nao dois", () => {
    const r = contarSms("oi 😀");
    expect(r.alfabeto).toBe("unicode");
    expect(r.caracteres).toBe(4);
  });
});

describe("contarSms — segmentos em GSM-7", () => {
  it("vazio custa zero", () => {
    expect(contarSms("").segmentos).toBe(0);
    expect(contarSms("").restanteNoSegmento).toBe(160);
  });

  it("160 caracteres cabem em um segmento", () => {
    const r = contarSms(repetir(160));
    expect(r.segmentos).toBe(1);
    expect(r.restanteNoSegmento).toBe(0);
  });

  it("161 caracteres custam dois — o limite cai para 153 por pedaco", () => {
    expect(contarSms(repetir(161)).segmentos).toBe(2);
  });

  it("306 ainda custam dois, 307 custam tres", () => {
    expect(contarSms(repetir(306)).segmentos).toBe(2);
    expect(contarSms(repetir(307)).segmentos).toBe(3);
  });

  it("caractere estendido ocupa duas posicoes", () => {
    const r = contarSms(repetir(159) + "€");
    expect(r.alfabeto).toBe("gsm");
    expect(r.caracteres).toBe(161);
    expect(r.segmentos).toBe(2);
  });
});

describe("contarSms — segmentos em unicode", () => {
  it("70 caracteres cabem em um segmento", () => {
    const r = contarSms("ç" + repetir(69));
    expect(r.alfabeto).toBe("unicode");
    expect(r.caracteres).toBe(70);
    expect(r.segmentos).toBe(1);
  });

  it("71 caracteres custam dois — o limite cai para 67", () => {
    expect(contarSms("ç" + repetir(70)).segmentos).toBe(2);
  });

  it("o mesmo texto custa o DOBRO so por causa do acento", () => {
    const semAcento = contarSms(repetir(140));
    const comAcento = contarSms("ã" + repetir(139));

    expect(semAcento.segmentos).toBe(1);
    expect(comAcento.segmentos).toBe(3);
  });
});
