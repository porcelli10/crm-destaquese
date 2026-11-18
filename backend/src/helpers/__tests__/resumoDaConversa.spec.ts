import {
  dataHoraDoBrasil,
  limparResumo,
  MAX_CARACTERES_POR_MENSAGEM,
  montarPedido,
  montarTranscricao,
  textoDaMensagem
} from "../resumoDaConversa";

describe("resumoDaConversa", () => {
  it("escreve a hora no fuso do Brasil, não no do servidor", () => {
    // 02:30 UTC = 23:30 do dia anterior em Brasília
    expect(dataHoraDoBrasil(new Date("2026-11-18T02:30:00Z"))).toBe("17/11/2026 23:30");
  });

  it("texto comum passa como está", () => {
    expect(textoDaMensagem({ body: " oi, tudo bem? ", mediaType: "conversation" })).toBe("oi, tudo bem?");
  });

  it("áudio com transcrição leva a transcrição", () => {
    expect(
      textoDaMensagem({ body: "", mediaType: "audio", transcription: "quero trocar a tela" })
    ).toBe("[áudio, transcrito] quero trocar a tela");
  });

  it("mídia sem texto vira um rótulo, e a legenda vai junto", () => {
    expect(textoDaMensagem({ body: "", mediaType: "image" })).toBe("[imagem]");
    expect(textoDaMensagem({ body: "orçamento", mediaType: "application" })).toBe("[documento] orçamento");
  });

  it("mensagem apagada é dita, não some", () => {
    expect(textoDaMensagem({ body: "x", isDeleted: true })).toBe("[mensagem apagada]");
  });

  it("corta mensagem gigante e diz que cortou", () => {
    const t = textoDaMensagem({ body: "a".repeat(MAX_CARACTERES_POR_MENSAGEM + 50) });
    expect(t.endsWith("[... cortado]")).toBe(true);
    expect(t.length).toBeLessThan(MAX_CARACTERES_POR_MENSAGEM + 20);
  });

  it("a transcrição descarta linha vazia e põe autor e hora", () => {
    const t = montarTranscricao([
      { quando: new Date("2026-11-18T15:00:00Z"), autor: "Maria", texto: "oi" },
      { quando: new Date("2026-11-18T15:01:00Z"), autor: "Agente de IA", texto: "" }
    ]);
    expect(t).toBe("[18/11/2026 12:00] Maria: oi");
  });

  it("no modo atualizar vai o resumo anterior; no novo, não", () => {
    const atualizar = montarPedido({
      modo: "atualizar",
      nomeDoContato: "Maria",
      transcricao: "x",
      resumoAnterior: "RESUMO VELHO"
    });
    expect(atualizar).toContain("RESUMO VELHO");
    expect(atualizar).toContain("<conversa>\nx\n</conversa>");

    const novo = montarPedido({ modo: "novo", nomeDoContato: "Maria", transcricao: "x", resumoAnterior: "RESUMO VELHO" });
    expect(novo).not.toContain("RESUMO VELHO");
  });

  it("avisa o modelo quando mensagens antigas ficaram de fora", () => {
    expect(montarPedido({ modo: "novo", nomeDoContato: "M", transcricao: "x", cortadas: 12 })).toContain("12 mais antigas");
    expect(montarPedido({ modo: "novo", nomeDoContato: "M", transcricao: "x" })).not.toContain("mais antigas");
  });

  it("limpa cerca de markdown e linhas em branco sobrando", () => {
    expect(limparResumo("```\nCliente: Maria\n\n\n\nO que quer: tela\n```")).toBe("Cliente: Maria\n\nO que quer: tela");
  });
});
