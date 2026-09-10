import { temMidiaNoEnvio } from "../temMidiaNoEnvio";

describe("temMidiaNoEnvio", () => {
  /*
   * A linha que custou uma tarde de atendimento: `upload.array("medias")` do
   * multer entrega `req.files = []` num corpo multipart SEM arquivo, e `[]` é
   * truthy. O `if (medias)` entrava no ramo de mídia, não fazia nada, e a rota
   * respondia "Mensagem enviada".
   */
  it("array VAZIO não é mídia — este é o caso do defeito", () => {
    expect(temMidiaNoEnvio([])).toBe(false);
  });

  it("array vazio é truthy, e é por isso que o teste acima existe", () => {
    // Deixado explícito porque é a única razão de a função existir.
    expect(Boolean([])).toBe(true);
  });

  it("undefined (corpo JSON, sem multipart) não é mídia", () => {
    expect(temMidiaNoEnvio(undefined)).toBe(false);
    expect(temMidiaNoEnvio(null)).toBe(false);
  });

  it("um arquivo é mídia", () => {
    expect(temMidiaNoEnvio([{ path: "/x.jpg" } as any])).toBe(true);
  });

  it("vários arquivos são mídia", () => {
    expect(
      temMidiaNoEnvio([{ path: "/a.jpg" } as any, { path: "/b.jpg" } as any])
    ).toBe(true);
  });
});
