import { deveRegistrarNumero } from "../EmbeddedSignupController";

/**
 * O `POST /{phone-number-id}/register` DESCONECTA o app WhatsApp Business do
 * celular do cliente, e nao tem desfazer. Estes testes existem para que a
 * assimetria nao seja "simplificada" um dia: na duvida, NAO registra.
 */
describe("quem decide registrar o numero e a Meta, pelo evento", () => {
  it("FINISH puro registra — foi onboarding comum", () => {
    expect(deveRegistrarNumero("FINISH")).toBe(true);
  });

  it("Coexistencia NAO registra", () => {
    /*
     * Registrar aqui derruba o WhatsApp do celular do cliente. Numa loja que
     * responde pelo aparelho — na Tupa sao 11.681 respostas pelo celular
     * contra 15 pelo CRM — isso para o atendimento.
     */
    expect(deveRegistrarNumero("FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING")).toBe(
      false
    );
  });

  it("evento AUSENTE nao registra", () => {
    // Bundle antigo em cache nao manda evento nenhum. Era exatamente esse o
    // cenario que fez o controller ignorar o booleano da tela ate 28/08.
    expect(deveRegistrarNumero(undefined)).toBe(false);
    expect(deveRegistrarNumero(null)).toBe(false);
    expect(deveRegistrarNumero("")).toBe(false);
  });

  it("evento DESCONHECIDO nao registra", () => {
    /*
     * A Meta acrescenta evento novo sem avisar (FINISH_ONLY_WABA apareceu
     * assim). Uma regua do tipo "tudo que nao e coexistencia registra"
     * transformaria cada evento novo num numero desconectado.
     */
    expect(deveRegistrarNumero("FINISH_ONLY_WABA")).toBe(false);
    expect(deveRegistrarNumero("CANCEL")).toBe(false);
    expect(deveRegistrarNumero("QUALQUER_COISA_NOVA")).toBe(false);
  });

  it("a comparacao e exata, sem prefixo", () => {
    // "FINISH" e prefixo de "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING": casar
    // por prefixo registraria justamente o caso que nunca pode ser registrado.
    expect(deveRegistrarNumero("FINISHED")).toBe(false);
    expect(deveRegistrarNumero("finish")).toBe(false);
  });
});
