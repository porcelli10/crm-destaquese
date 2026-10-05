import { lerMensagemDoMessenger } from "../mensagemDoMessenger";
import { motivoDaFalhaNoEnvio } from "../motivoDaFalhaNoEnvio";
import { estaForaDaJanela } from "../../services/MessengerServices/messengerApi";

describe("lerMensagemDoMessenger", () => {
  it("texto", () => {
    expect(lerMensagemDoMessenger({ text: "oi" })).toEqual({ body: "oi" });
  });

  it("imagem vira image com a URL do CDN", () => {
    const r = lerMensagemDoMessenger({
      attachments: [{ type: "image", payload: { url: "https://cdn/x.jpg" } }]
    });
    expect(r.media).toEqual({ mediaType: "image", url: "https://cdn/x.jpg" });
  });

  it("arquivo vira application; áudio vira audio", () => {
    expect(
      lerMensagemDoMessenger({ attachments: [{ type: "file", payload: { url: "u" } }] }).media?.mediaType
    ).toBe("application");
    expect(
      lerMensagemDoMessenger({ attachments: [{ type: "audio", payload: { url: "u" } }] }).media?.mediaType
    ).toBe("audio");
  });

  it("localização usa a URL que a tela reconhece como card", () => {
    const r = lerMensagemDoMessenger({
      attachments: [{ type: "location", payload: { coordinates: { lat: -3.1, long: -60.02 } } }]
    });
    expect(r.body).toBe("https://maps.google.com/maps?q=-3.1,-60.02");
    expect(r.media).toBeUndefined();
  });

  it("link compartilhado (fallback) não vira balão vazio", () => {
    const r = lerMensagemDoMessenger({
      attachments: [{ type: "fallback", title: "Titulo", url: "https://site" }]
    });
    expect(r.body).toContain("Titulo");
    expect(r.body).toContain("https://site");
  });

  it("anexo sem URL cai no texto", () => {
    expect(lerMensagemDoMessenger({ text: "t", attachments: [{ type: "image", payload: {} }] })).toEqual({ body: "t" });
  });
});

describe("janela do Messenger", () => {
  const erro = (e: any) => ({ response: { data: { error: e } } });

  it("reconhece pelo subcódigo e pelo texto", () => {
    expect(estaForaDaJanela(erro({ code: 10, error_subcode: 2018278 }))).toBe(true);
    expect(estaForaDaJanela(erro({ code: 10, message: "This message is sent outside of allowed window." }))).toBe(true);
    expect(estaForaDaJanela(erro({ code: 100, message: "outro erro" }))).toBe(false);
    expect(estaForaDaJanela({})).toBe(false);
  });

  it("a frase fala de Messenger e não manda usar template", () => {
    const frase = motivoDaFalhaNoEnvio(erro({ code: 10, error_subcode: 2018278 }), "messenger");
    expect(frase).toContain("Messenger");
    expect(frase).toContain("não tem template");
  });
});
