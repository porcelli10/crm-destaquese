import { ehCoexistencia } from "../EmbeddedSignupController";

/**
 * O `POST /{phone-number-id}/register` DESCONECTA o app WhatsApp Business do
 * celular do cliente, e nao tem desfazer. Ate 2026-09-02 quem decidia chama-lo
 * era o evento da Meta, e estes testes guardavam essa assimetria.
 *
 * Hoje o Embedded Signup NAO registra nunca — o registro virou acao manual, em
 * `POST /whatsapp/:id/register-cloud`. Sobrou para o evento uma pergunta bem
 * menos perigosa: a conexao esta em Coexistencia? E a assimetria da resposta
 * inverteu de lado, de proposito.
 */
describe("ehCoexistencia — na duvida, ASSUME coexistencia", () => {
  it("o evento de Coexistencia e coexistencia", () => {
    expect(ehCoexistencia("FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING")).toBe(true);
  });

  it("FINISH puro NAO e coexistencia — foi onboarding comum", () => {
    expect(ehCoexistencia("FINISH")).toBe(false);
  });

  it("evento AUSENTE assume coexistencia", () => {
    /*
     * Aqui a inversao importa. Enquanto este campo decidia o /register, o lado
     * seguro era NAO registrar. Agora ele decide so se vale pedir o historico
     * do app: pedir para um numero que nao esta no aparelho custa um #131000
     * no log; NAO pedir para um que esta custa 180 dias de conversa, e a
     * janela da Meta e de 24h, sem segunda chance.
     */
    expect(ehCoexistencia(undefined)).toBe(true);
    expect(ehCoexistencia(null)).toBe(true);
    expect(ehCoexistencia("")).toBe(true);
  });

  it("evento DESCONHECIDO assume coexistencia", () => {
    /*
     * O v4 trouxe tres eventos novos de uma vez (FINISH_ONLY_WABA,
     * FINISH_OBO_MIGRATION, FINISH_GRANT_ONLY_API_ACCESS). Cair no lado que so
     * custa uma linha de log e o que impede que o proximo nome inventado pela
     * Meta perca o historico de um cliente.
     */
    expect(ehCoexistencia("FINISH_ONLY_WABA")).toBe(true);
    expect(ehCoexistencia("FINISH_OBO_MIGRATION")).toBe(true);
    expect(ehCoexistencia("FINISH_GRANT_ONLY_API_ACCESS")).toBe(true);
    expect(ehCoexistencia("QUALQUER_COISA_NOVA")).toBe(true);
  });

  it("a comparacao e exata, sem prefixo nem caixa", () => {
    // "FINISH" e prefixo de "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING": casar
    // por prefixo trataria a coexistencia como onboarding comum.
    expect(ehCoexistencia("FINISHED")).toBe(true);
    expect(ehCoexistencia("finish")).toBe(true);
  });
});
