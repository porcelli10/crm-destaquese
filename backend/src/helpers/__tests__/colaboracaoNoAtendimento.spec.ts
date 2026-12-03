import {
  destinatariosDaNota,
  ligado,
  podeAdicionarParticipante,
  podeRemoverParticipante,
  tituloDoAvisoDaNota
} from "../colaboracaoNoAtendimento";

describe("participantes e nota interna", () => {
  it("só 'enabled' liga", () => {
    expect(ligado("enabled")).toBe(true);
    expect(ligado("disabled")).toBe(false);
    expect(ligado(undefined)).toBe(false);
  });

  it("dono, admin e quem vê todas adicionam; outro atendente não", () => {
    expect(podeAdicionarParticipante(5, { usuarioId: 5 })).toBe(true);
    expect(podeAdicionarParticipante(5, { usuarioId: 9, perfil: "admin" })).toBe(true);
    expect(podeAdicionarParticipante(5, { usuarioId: 9, veTodas: true })).toBe(true);
    expect(podeAdicionarParticipante(5, { usuarioId: 9, perfil: "user" })).toBe(false);
    // Sem dono, só admin/supervisor: atendente comum não monta a conversa de ninguém.
    expect(podeAdicionarParticipante(null, { usuarioId: 9 })).toBe(false);
  });

  it("o participante pode sair sozinho", () => {
    expect(podeRemoverParticipante(5, 9, { usuarioId: 9 })).toBe(true);
    expect(podeRemoverParticipante(5, 9, { usuarioId: 7 })).toBe(false);
    expect(podeRemoverParticipante(5, 9, { usuarioId: 5 })).toBe(true);
  });

  it("a nota avisa dono e participantes, menos quem escreveu, sem repetir", () => {
    expect(destinatariosDaNota(5, [9, 9, 3], 3)).toEqual([5, 9]);
    expect(destinatariosDaNota(null, [9], 9)).toEqual([]);
  });

  it("o título do aviso corta a nota longa", () => {
    const t = tituloDoAvisoDaNota("Ana", "a\n\nb ".repeat(80));
    expect(t.startsWith("Nota interna de Ana: a b")).toBe(true);
    expect(t.length).toBeLessThanOrEqual(122);
    expect(tituloDoAvisoDaNota(null, "oi")).toBe("Nota interna de um colega: oi");
  });
});
