import referralDoWhatsappWeb, {
  acharExternalAdReply
} from "../referralDoWhatsappWeb";

/*
 * O anúncio Click-to-WhatsApp numa mensagem do WhatsApp Web (uazapi). Não há
 * `referral` como na Cloud API: o dado vem em `contextInfo.externalAdReply`,
 * em caminho e caixa que variam por versão do whatsmeow.
 */
describe("referralDoWhatsappWeb", () => {
  const anuncio = {
    title: "Saiba Mais!",
    body: "ECONOMIZE NA TROCA DE VIDRO\nsegunda linha",
    mediaType: "IMAGE",
    sourceType: "ad",
    sourceId: "120243943184170114",
    sourceUrl: "https://fb.me/abc",
    ctwaClid: "Afc123"
  };

  it("lê o anúncio dentro de content.extendedTextMessage.contextInfo", () => {
    const msg = {
      messageType: "ExtendedTextMessage",
      text: "Olá, vi o anúncio",
      content: { contextInfo: { externalAdReply: anuncio } }
    };
    expect(referralDoWhatsappWeb(msg)).toEqual({
      source_id: "120243943184170114",
      source_type: "ad",
      source_url: "https://fb.me/abc",
      headline: "Saiba Mais!",
      body: "ECONOMIZE NA TROCA DE VIDRO\nsegunda linha",
      media_type: "IMAGE",
      ctwa_clid: "Afc123"
    });
  });

  it("aceita a caixa do whatsmeow (SourceID, CtwaClid, ExternalAdReply) e o enum numérico da mídia", () => {
    const msg = {
      Message: {
        ExtendedTextMessage: {
          ContextInfo: {
            ExternalAdReply: {
              SourceID: "999",
              SourceURL: "https://instagram.com/p/x",
              SourceType: "AD",
              Title: "t",
              MediaType: 2,
              CtwaClid: "c"
            }
          }
        }
      }
    };
    expect(referralDoWhatsappWeb(msg)).toMatchObject({
      source_id: "999",
      source_url: "https://instagram.com/p/x",
      source_type: "ad",
      media_type: "video",
      ctwa_clid: "c"
    });
  });

  it("cartão de link comum (sem sourceId) NÃO é anúncio", () => {
    const msg = {
      content: { contextInfo: { externalAdReply: { title: "Meu site", sourceUrl: "https://x.com" } } }
    };
    expect(referralDoWhatsappWeb(msg)).toBeNull();
  });

  it("mensagem comum, nula ou lixo devolve null sem lançar", () => {
    expect(referralDoWhatsappWeb({ text: "oi" })).toBeNull();
    expect(referralDoWhatsappWeb(null)).toBeNull();
    expect(referralDoWhatsappWeb("texto")).toBeNull();
  });

  it("payload circular ou gigante não trava a busca", () => {
    const circular: any = { a: {} };
    circular.a.volta = circular;
    expect(acharExternalAdReply(circular)).toBeNull();
    let fundo: any = { externalAdReply: { sourceId: "1" } };
    for (let i = 0; i < 50; i++) fundo = { n: fundo };
    expect(acharExternalAdReply(fundo)).toBeNull(); // além do teto de profundidade
  });
});
