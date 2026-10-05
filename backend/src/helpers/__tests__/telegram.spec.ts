import {
  idDaMensagem,
  lerMensagem,
  nomeDoContato,
  rotuloDeNaoSuportada
} from "../mensagemDoTelegram";
import { motivoDoTelegram } from "../motivoDoTelegram";
import { metodoDeEnvioDoTelegram } from "../metodoDeEnvioDoTelegram";

describe("mensagemDoTelegram", () => {
  it("o id leva bot e chat, porque o message_id é por conversa", () => {
    expect(idDaMensagem(1, 2, 3)).toBe("tg_1_2_3");
    expect(idDaMensagem(1, 2, 3)).not.toBe(idDaMensagem(1, 9, 3));
  });

  it("lê texto", () => {
    expect(lerMensagem({ text: "oi" })).toEqual({ body: "oi" });
  });

  it("foto usa a maior resolução e a legenda", () => {
    const r = lerMensagem({
      photo: [{ file_id: "p" }, { file_id: "g" }],
      caption: "olha"
    });
    expect(r.body).toBe("olha");
    expect(r.media?.fileId).toBe("g");
    expect(r.media?.mediaType).toBe("image");
  });

  it("voz vira áudio ogg", () => {
    const r = lerMensagem({ voice: { file_id: "v", mime_type: "audio/ogg" } });
    expect(r.media?.mediaType).toBe("audio");
    expect(r.media?.extensao).toBe("ogg");
  });

  it("documento imagem vira image e mantém o nome como corpo", () => {
    const r = lerMensagem({
      document: { file_id: "d", mime_type: "image/png", file_name: "a.png" }
    });
    expect(r.media?.mediaType).toBe("image");
    expect(r.body).toBe("a.png");
  });

  it("localização usa a URL que a tela reconhece como card", () => {
    expect(lerMensagem({ location: { latitude: -3.1, longitude: -60.02 } }).body).toBe(
      "https://maps.google.com/maps?q=-3.1,-60.02"
    );
  });

  it("figurinha animada não vira imagem", () => {
    const r = lerMensagem({ sticker: { file_id: "s", is_animated: true, emoji: "x" } });
    expect(r.media).toBeUndefined();
    expect(r.body).toContain("Figurinha");
  });

  it("tipo desconhecido não vira balão vazio", () => {
    expect(lerMensagem({ dice: {} }).body).toBe("");
    expect(rotuloDeNaoSuportada({ message_id: 1, chat: {}, dice: {} })).toContain("dice");
  });

  it("nome: pessoa, depois @usuario, depois o id", () => {
    expect(nomeDoContato({ first_name: "Ana", last_name: "Lima" }, { id: 5 })).toBe("Ana Lima");
    expect(nomeDoContato({ username: "ana" }, { id: 5 })).toBe("@ana");
    expect(nomeDoContato({}, { id: 5 })).toBe("5");
  });
});

describe("motivoDoTelegram", () => {
  it("bot bloqueado", () => {
    expect(
      motivoDoTelegram({ errorCode: 403, description: "Forbidden: bot was blocked by the user" })
    ).toContain("bloqueou");
  });

  it("chat not found manda o cliente dar /start", () => {
    expect(motivoDoTelegram({ errorCode: 400, description: "Bad Request: chat not found" })).toContain("/start");
  });

  it("token revogado", () => {
    expect(motivoDoTelegram({ errorCode: 401, description: "Unauthorized" })).toContain("token");
  });

  it("sem informação cai na chave antiga", () => {
    expect(motivoDoTelegram({})).toBe("ERR_SENDING_WAPP_MSG");
  });

  it("erro desconhecido repassa o que o Telegram disse", () => {
    expect(motivoDoTelegram({ errorCode: 400, description: "algo novo" })).toContain("algo novo");
  });
});

describe("metodoDeEnvioDoTelegram", () => {
  it.each([
    ["image/jpeg", false, "sendPhoto"],
    ["image/webp", false, "sendDocument"],
    ["video/mp4", false, "sendVideo"],
    ["video/quicktime", false, "sendDocument"],
    ["audio/mpeg", false, "sendAudio"],
    ["audio/ogg", true, "sendVoice"],
    ["application/pdf", false, "sendDocument"]
  ])("%s voz=%s -> %s", (mime, voz, esperado) => {
    expect(metodoDeEnvioDoTelegram(mime as string, voz as boolean).metodo).toBe(esperado);
  });
});
