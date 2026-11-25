import {
  dataDaCopia,
  precisaDeFoto,
  fotoDoChat,
  RENOVAR_APOS_MS
} from "../FotoDePerfilUazapi";

describe("FotoDePerfilUazapi — regras", () => {
  const agora = 1_800_000_000_000;

  it("lê a data da cópia local pelo nome do arquivo", () => {
    expect(dataDaCopia(`https://api/public/uazapi-foto-${agora}.jpg`)).toBe(agora);
    expect(dataDaCopia("https://pps.whatsapp.net/v/t61/abc.jpg")).toBeNull();
    expect(dataDaCopia(null)).toBeNull();
  });

  it("busca foto quando não há, quando é nopicture ou é de outra origem", () => {
    expect(precisaDeFoto(undefined, agora)).toBe(true);
    expect(precisaDeFoto("", agora)).toBe(true);
    expect(precisaDeFoto("https://api/public/nopicture.png", agora)).toBe(true);
    expect(precisaDeFoto("https://pps.whatsapp.net/x.jpg", agora)).toBe(true);
  });

  it("cópia nova não é rebuscada; cópia velha é renovada", () => {
    expect(precisaDeFoto(`https://api/public/uazapi-foto-${agora - 1000}.jpg`, agora)).toBe(false);
    expect(
      precisaDeFoto(`https://api/public/uazapi-foto-${agora - RENOVAR_APOS_MS - 1}.jpg`, agora)
    ).toBe(true);
  });

  it("prefere a prévia pequena do objeto chat do webhook", () => {
    expect(fotoDoChat({ image: "https://a/grande.jpg", imagePreview: "https://a/peq.jpg" })).toBe(
      "https://a/peq.jpg"
    );
    expect(fotoDoChat({ image: "https://a/grande.jpg" })).toBe("https://a/grande.jpg");
    expect(fotoDoChat(undefined)).toBe("");
  });
});
