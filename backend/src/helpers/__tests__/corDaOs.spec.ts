import {
  COR_PADRAO_DA_OS,
  contraste,
  coresDaOs,
  normalizarCor
} from "../corDaOs";

describe("corDaOs", () => {
  it("normaliza #abc e aabbcc, recusa o resto", () => {
    expect(normalizarCor("#abc")).toBe("#AABBCC");
    expect(normalizarCor("1a2b3c")).toBe("#1A2B3C");
    expect(normalizarCor(" #682ee3 ")).toBe("#682EE3");
    expect(normalizarCor("roxo")).toBeNull();
    expect(normalizarCor("#12345")).toBeNull();
    expect(normalizarCor(null)).toBeNull();
  });

  it("sem cor válida, vale o roxo de sempre e o PDF não muda", () => {
    const c = coresDaOs(undefined);
    expect(c.marca).toBe(COR_PADRAO_DA_OS);
    expect(c.sobreMarca).toBe("#FFFFFF");
    expect(c.texto).toBe(COR_PADRAO_DA_OS);
    expect(coresDaOs("lixo").marca).toBe(COR_PADRAO_DA_OS);
  });

  it("cor clara: texto escuro na faixa e título escurecido até 4,5:1", () => {
    const c = coresDaOs("#FFE066");
    expect(c.sobreMarca).toBe("#1A1A1A");
    expect(contraste(c.texto, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
  });

  it("cor escura: texto branco na faixa e título na própria cor", () => {
    const c = coresDaOs("#0B3D91");
    expect(c.sobreMarca).toBe("#FFFFFF");
    expect(c.texto).toBe("#0B3D91");
  });

  it("branco puro não trava o laço e sai legível", () => {
    const c = coresDaOs("#FFFFFF");
    expect(contraste(c.texto, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
  });
});
