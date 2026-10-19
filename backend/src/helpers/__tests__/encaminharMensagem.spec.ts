import { destinosValidos, planoDeEncaminhamento } from "../encaminharMensagem";

describe("planoDeEncaminhamento", () => {
  it("texto vai como texto", () => {
    expect(planoDeEncaminhamento({ body: "Olá", mediaType: "conversation" })).toEqual({
      tipo: "texto",
      corpo: "Olá"
    });
  });

  it("foto leva a legenda e o nome do arquivo", () => {
    const plano = planoDeEncaminhamento({
      body: "Seu aparelho pronto",
      mediaType: "image",
      mediaUrl: "abc123.jpg"
    });
    expect(plano).toEqual({
      tipo: "midia",
      arquivo: "abc123.jpg",
      legenda: "Seu aparelho pronto",
      nomeOriginal: "abc123.jpg",
      notaDeVoz: false
    });
  });

  it("corpo que é só nome de arquivo não vira legenda", () => {
    const plano = planoDeEncaminhamento({ body: "IMG-2026.jpg", mediaType: "image", mediaUrl: "x.jpg" });
    expect(plano.tipo === "midia" && plano.legenda).toBe("");
  });

  it("documento usa o nome que o cliente viu", () => {
    const plano = planoDeEncaminhamento({ body: "orcamento.pdf", mediaType: "document", mediaUrl: "9f8e.pdf" });
    expect(plano.tipo === "midia" && plano.nomeOriginal).toBe("orcamento.pdf");
  });

  it("áudio ogg vai como nota de voz e sem legenda", () => {
    const plano = planoDeEncaminhamento({ body: "algo", mediaType: "audio", mediaUrl: "voz.oga" });
    expect(plano).toMatchObject({ tipo: "midia", legenda: "", notaDeVoz: true });
  });

  it("um valor estranho no banco não escapa da pasta de mídia", () => {
    const plano = planoDeEncaminhamento({ mediaType: "image", mediaUrl: "../../etc/passwd" });
    expect(plano.tipo === "midia" && plano.arquivo).toBe("passwd");
  });

  it("recusa apagada, placeholder, contato compartilhado e vazia", () => {
    expect(planoDeEncaminhamento({ body: "oi", isDeleted: true }).tipo).toBe("recusada");
    expect(planoDeEncaminhamento({ body: "x", mediaType: "media_placeholder" }).tipo).toBe("recusada");
    expect(
      planoDeEncaminhamento({ body: '[{"name":{"formatted_name":"A"},"vcard":"x"}]', mediaType: "conversation" }).tipo
    ).toBe("recusada");
    expect(planoDeEncaminhamento({ body: "  " }).tipo).toBe("recusada");
  });
});

describe("destinosValidos", () => {
  it("deixa só inteiros positivos, sem repetir", () => {
    expect(destinosValidos([3, "3", "4", -1, "abc", 0, 2.5])).toEqual([3, 4]);
    expect(destinosValidos("1")).toEqual([]);
  });
});
