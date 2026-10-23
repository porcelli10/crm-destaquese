jest.mock("../../TemplateServices/PrepararCarrosselService", () => ({
  __esModule: true,
  subirArquivoDoCard: jest.fn()
}));
jest.mock("../MidiaDoCabecalhoService", () => ({
  __esModule: true,
  cacheDaMidiaValido: (id: any, em: any) => Boolean(id && em)
}));

import { subirArquivoDoCard } from "../../TemplateServices/PrepararCarrosselService";
import { midiaDoCardEmCache, limparMidiasDoCarrossel } from "../MidiaDoCarrosselService";

const arquivo = (nome: string) => ({ nomeNoDisco: nome, mimetype: "image/jpeg", nomeExibido: nome });

beforeEach(() => {
  jest.clearAllMocks();
  limparMidiasDoCarrossel();
  let n = 0;
  (subirArquivoDoCard as jest.Mock).mockImplementation(async () => `meta${++n}`);
});

describe("midiaDoCardEmCache", () => {
  it("sobe uma vez por conexão e arquivo, mesmo com disparos em paralelo", async () => {
    const w: any = { id: 7 };
    const ids = await Promise.all([
      midiaDoCardEmCache(w, arquivo("a.jpg"), 0),
      midiaDoCardEmCache(w, arquivo("a.jpg"), 0),
      midiaDoCardEmCache(w, arquivo("a.jpg"), 0)
    ]);
    expect(ids).toEqual(["meta1", "meta1", "meta1"]);
    expect(await midiaDoCardEmCache(w, arquivo("a.jpg"), 0)).toBe("meta1");
    expect(subirArquivoDoCard).toHaveBeenCalledTimes(1);
  });

  it("outro arquivo ou outra conexão sobe de novo", async () => {
    await midiaDoCardEmCache({ id: 7 } as any, arquivo("a.jpg"), 0);
    await midiaDoCardEmCache({ id: 7 } as any, arquivo("b.jpg"), 1);
    await midiaDoCardEmCache({ id: 8 } as any, arquivo("a.jpg"), 0);
    expect(subirArquivoDoCard).toHaveBeenCalledTimes(3);
  });

  it("falha não fica guardada", async () => {
    (subirArquivoDoCard as jest.Mock).mockRejectedValueOnce(new Error("rede"));
    await expect(midiaDoCardEmCache({ id: 7 } as any, arquivo("a.jpg"), 0)).rejects.toThrow("rede");
    expect(await midiaDoCardEmCache({ id: 7 } as any, arquivo("a.jpg"), 0)).toBe("meta1");
  });
});
