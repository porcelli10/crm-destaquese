import { gruposDeMidia } from "../gruposDeMidia";

const foto = (id, min, extra = {}) => ({
  id,
  mediaType: "image",
  mediaUrl: `https://x/public/${id}.jpg`,
  fromMe: false,
  createdAt: new Date(2026, 9, 19, 10, min).toISOString(),
  ...extra,
});
const texto = (id, min) => ({
  id,
  mediaType: "conversation",
  fromMe: false,
  createdAt: new Date(2026, 9, 19, 10, min).toISOString(),
});

describe("gruposDeMidia", () => {
  it("agrupa fotos seguidas e aponta para a última", () => {
    const g = gruposDeMidia([foto("a", 0), foto("b", 0), foto("c", 1)]);
    expect(g).toEqual({ 2: ["a", "b", "c"] });
  });

  it("foto sozinha não vira leva", () => {
    expect(gruposDeMidia([foto("a", 0), texto("t", 1)])).toEqual({});
  });

  it("texto no meio quebra a leva", () => {
    const g = gruposDeMidia([
      foto("a", 0),
      foto("b", 0),
      texto("t", 0),
      foto("c", 1),
      foto("d", 1),
    ]);
    expect(g).toEqual({ 1: ["a", "b"], 4: ["c", "d"] });
  });

  it("lados diferentes não se misturam", () => {
    const g = gruposDeMidia([foto("a", 0), foto("b", 0, { fromMe: true })]);
    expect(g).toEqual({});
  });

  it("intervalo grande quebra a leva", () => {
    expect(gruposDeMidia([foto("a", 0), foto("b", 30)])).toEqual({});
  });

  it("vídeo entra; apagada e sem arquivo não", () => {
    const g = gruposDeMidia([
      foto("a", 0),
      foto("v", 0, { mediaType: "video" }),
      foto("x", 0, { isDeleted: true }),
    ]);
    expect(g).toEqual({ 1: ["a", "v"] });
  });
});
