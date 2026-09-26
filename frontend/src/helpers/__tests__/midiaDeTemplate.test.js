import {
  formatoDoArquivo,
  rotuloDoFormato,
  erroDoArquivoDeCabecalho,
  LIMITES,
} from "../midiaDeTemplate";

const arq = (type, size) => ({ type, size, name: "x" });

describe("formatoDoArquivo", () => {
  it("reconhece foto, vídeo e PDF", () => {
    expect(formatoDoArquivo(arq("image/png", 1))).toBe("IMAGE");
    expect(formatoDoArquivo(arq("video/mp4", 1))).toBe("VIDEO");
    expect(formatoDoArquivo(arq("application/pdf", 1))).toBe("DOCUMENT");
  });

  it("recusa o que a Meta não aceita no cabeçalho", () => {
    expect(formatoDoArquivo(arq("image/gif", 1))).toBeNull();
    expect(formatoDoArquivo(null)).toBeNull();
  });
});

describe("erroDoArquivoDeCabecalho", () => {
  it("sem arquivo, pede o arquivo", () => {
    expect(erroDoArquivoDeCabecalho(null)).toMatch(/Escolha/);
  });

  it("vídeo de 40 MB é barrado ANTES do upload", () => {
    expect(erroDoArquivoDeCabecalho(arq("video/mp4", 40 * 1024 * 1024))).toMatch(/16 MB/);
  });

  it("cada tipo tem o seu teto", () => {
    expect(erroDoArquivoDeCabecalho(arq("video/mp4", 10 * 1024 * 1024))).toBe("");
    expect(erroDoArquivoDeCabecalho(arq("image/jpeg", 10 * 1024 * 1024))).toMatch(/5 MB/);
  });

  it("os limites são os da Meta", () => {
    expect(LIMITES.VIDEO).toBe(16 * 1024 * 1024);
  });
});

describe("rotuloDoFormato", () => {
  it("fala português na tela", () => {
    expect(rotuloDoFormato("VIDEO")).toBe("vídeo");
    expect(rotuloDoFormato(null)).toBe("arquivo");
  });
});
