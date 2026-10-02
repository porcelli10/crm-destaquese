import { requisicaoPermitidaNaVisita } from "../visitaSomenteLeitura";

describe("requisicaoPermitidaNaVisita", () => {
  it("deixa ler", () => {
    expect(requisicaoPermitidaNaVisita("GET", "/tickets")).toBe(true);
    expect(requisicaoPermitidaNaVisita("get", "/reports/tickets?x=1")).toBe(true);
    expect(requisicaoPermitidaNaVisita("OPTIONS", "/tickets")).toBe(true);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"])(
    "barra %s em rota de dado",
    metodo => {
      expect(requisicaoPermitidaNaVisita(metodo, "/messages/1")).toBe(false);
      expect(requisicaoPermitidaNaVisita(metodo, "/tickets/1")).toBe(false);
    }
  );

  it("deixa sair da sessão e trocar de empresa visitada", () => {
    expect(requisicaoPermitidaNaVisita("DELETE", "/auth/logout")).toBe(true);
    expect(requisicaoPermitidaNaVisita("POST", "/companies/9/visitar")).toBe(true);
    expect(requisicaoPermitidaNaVisita("POST", "/companies/9/visitar/")).toBe(true);
  });

  it("a exceção não vaza para rotas parecidas", () => {
    expect(requisicaoPermitidaNaVisita("POST", "/companies/9")).toBe(false);
    expect(requisicaoPermitidaNaVisita("DELETE", "/companies/9/visitar")).toBe(false);
    expect(requisicaoPermitidaNaVisita("POST", "/companies/9/visitar/x")).toBe(false);
    expect(requisicaoPermitidaNaVisita("DELETE", "/auth/logout/x")).toBe(false);
  });
});
