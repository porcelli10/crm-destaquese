import {
  alcancaUsuario,
  ctaUrlValida,
  lerCompanyIds,
  normalizarComunicado,
  podeGerenciarComunicados
} from "../comunicado";

describe("comunicados do sistema", () => {
  it("só super ou admin da Empresa 1 gerencia", () => {
    expect(podeGerenciarComunicados({ companyId: 1, profile: "admin" })).toBe(true);
    expect(podeGerenciarComunicados({ companyId: 1, profile: "user" })).toBe(false);
    expect(podeGerenciarComunicados({ companyId: 1, profile: "user", super: true })).toBe(true);
    expect(podeGerenciarComunicados({ companyId: 9, profile: "admin" })).toBe(false);
  });

  it("link do botão: rota do painel ou http(s), nunca javascript:", () => {
    expect(ctaUrlValida("/kanban")).toBe(true);
    expect(ctaUrlValida("https://youtu.be/x")).toBe(true);
    expect(ctaUrlValida("javascript:alert(1)")).toBe(false);
    expect(ctaUrlValida("//evil.com")).toBe(false);
    expect(ctaUrlValida("data:text/html,x")).toBe(false);
  });

  it("devolve todos os erros de uma vez", () => {
    const { dados, erros } = normalizarComunicado({ title: "", text: "", ctaLabel: "Ver" });
    expect(dados).toBeUndefined();
    expect(erros.length).toBe(3);
  });

  it("normaliza o válido", () => {
    const { dados } = normalizarComunicado({
      title: "  Novidade  ",
      text: "linha 1\r\nlinha 2",
      ctaLabel: "Ver",
      ctaUrl: "/kanban",
      companyIds: ["9", 9, "x", 21],
      onlyAdmins: "true"
    });
    expect(dados).toEqual({
      title: "Novidade",
      text: "linha 1\nlinha 2",
      ctaLabel: "Ver",
      ctaUrl: "/kanban",
      companyIds: [9, 21],
      onlyAdmins: true
    });
  });

  it("lista de empresas vazia ou ilegível = todas", () => {
    expect(lerCompanyIds(null)).toBeNull();
    expect(lerCompanyIds("[]")).toBeNull();
    expect(lerCompanyIds("lixo")).toBeNull();
    expect(lerCompanyIds("[3,3,4]")).toEqual([3, 4]);
  });

  it("alcance por empresa e perfil", () => {
    const todas = { companyIds: null, onlyAdmins: false };
    const soNove = { companyIds: "[9]", onlyAdmins: false };
    const soAdmin = { companyIds: null, onlyAdmins: true };
    expect(alcancaUsuario(todas, { companyId: 5, profile: "user" })).toBe(true);
    expect(alcancaUsuario(soNove, { companyId: 5, profile: "admin" })).toBe(false);
    expect(alcancaUsuario(soNove, { companyId: 9, profile: "user" })).toBe(true);
    expect(alcancaUsuario(soAdmin, { companyId: 9, profile: "user" })).toBe(false);
    expect(alcancaUsuario(soAdmin, { companyId: 9, profile: "admin" })).toBe(true);
  });
});
