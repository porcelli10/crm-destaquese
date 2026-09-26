import {
  formatoDoMime,
  erroDoArquivoDeCabecalho,
  componenteDeCabecalho,
  parametroDeCabecalho,
  jaTemCabecalho,
  comCabecalhoDeMidia,
  LIMITES_DE_TAMANHO
} from "../cabecalhoDeMidiaDoTemplate";

describe("formatoDoMime", () => {
  it("reconhece o que a Meta aceita", () => {
    expect(formatoDoMime("image/jpeg")).toBe("IMAGE");
    expect(formatoDoMime("video/mp4")).toBe("VIDEO");
    expect(formatoDoMime("application/pdf")).toBe("DOCUMENT");
  });

  it("ignora charset e caixa", () => {
    expect(formatoDoMime("IMAGE/PNG; charset=binary")).toBe("IMAGE");
  });

  it("recusa o resto (GIF inclusive: só existe na Marketing Messages API)", () => {
    expect(formatoDoMime("image/gif")).toBeNull();
    expect(formatoDoMime("video/quicktime")).toBeNull();
    expect(formatoDoMime(undefined)).toBeNull();
  });
});

describe("erroDoArquivoDeCabecalho", () => {
  it("aceita arquivo dentro do limite", () => {
    expect(erroDoArquivoDeCabecalho({ mimetype: "video/mp4", size: 5_000_000 })).toBe("");
  });

  it("recusa tipo fora da lista", () => {
    expect(erroDoArquivoDeCabecalho({ mimetype: "image/gif", size: 10 })).toMatch(/JPG/);
  });

  it("recusa arquivo acima do teto do PRÓPRIO tipo", () => {
    // 10 MB passa em vídeo (16 MB) e falha em imagem (5 MB)
    expect(erroDoArquivoDeCabecalho({ mimetype: "video/mp4", size: 10 * 1024 * 1024 })).toBe("");
    expect(erroDoArquivoDeCabecalho({ mimetype: "image/png", size: 10 * 1024 * 1024 })).toMatch(
      /limite/
    );
  });

  it("sem arquivo é erro", () => {
    expect(erroDoArquivoDeCabecalho(undefined)).toMatch(/Nenhum arquivo/);
  });

  it("os tetos são os da Meta", () => {
    expect(LIMITES_DE_TAMANHO.IMAGE).toBe(5 * 1024 * 1024);
    expect(LIMITES_DE_TAMANHO.VIDEO).toBe(16 * 1024 * 1024);
  });
});

describe("criação", () => {
  it("monta o HEADER com o handle da amostra", () => {
    expect(componenteDeCabecalho("VIDEO", "4::aW")).toEqual({
      type: "HEADER",
      format: "VIDEO",
      example: { header_handle: ["4::aW"] }
    });
  });
});

describe("envio", () => {
  it("monta o parâmetro com a chave do tipo", () => {
    expect(parametroDeCabecalho("IMAGE", "https://x/y.png")).toEqual({
      type: "header",
      parameters: [{ type: "image", image: { link: "https://x/y.png" } }]
    });
    expect(parametroDeCabecalho("DOCUMENT", "https://x/y.pdf")).toEqual({
      type: "header",
      parameters: [{ type: "document", document: { link: "https://x/y.pdf" } }]
    });
  });

  it("sem formato ou sem link não monta nada (header vazio a Meta recusa)", () => {
    expect(parametroDeCabecalho(null, "https://x")).toBeNull();
    expect(parametroDeCabecalho("IMAGE", "")).toBeNull();
  });

  it("injeta o header ANTES do resto", () => {
    const body = { type: "body", parameters: [{ type: "text", text: "Ana" }] };
    const saida = comCabecalhoDeMidia([body], "IMAGE", "https://x/y.png");
    expect(saida?.[0].type).toBe("header");
    expect(saida?.[1]).toBe(body);
  });

  it("não sobrescreve cabeçalho que o chamador já mandou", () => {
    const meu = [{ type: "header", parameters: [] }];
    expect(jaTemCabecalho(meu)).toBe(true);
    expect(comCabecalhoDeMidia(meu, "IMAGE", "https://x/y.png")).toBe(meu);
  });

  it("template sem mídia passa intacto", () => {
    const body = [{ type: "body", parameters: [] }];
    expect(comCabecalhoDeMidia(body, null, null)).toBe(body);
    expect(comCabecalhoDeMidia(undefined, null, null)).toBeUndefined();
  });
});
