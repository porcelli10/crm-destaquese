import {
  MOTIVO_DE_PARADA,
  STATUS_DO_FUNIL,
  ehStatusDeFunilValido,
  passoAtravessaJanelaFechada
} from "../statusDoFunil";

describe("statusDoFunil", () => {
  it("a lista de status é fechada", () => {
    expect([...STATUS_DO_FUNIL]).toEqual(["andando", "concluido", "parado"]);
  });

  it("valor de fora não é status", () => {
    expect(ehStatusDeFunilValido("andando")).toBe(true);
    expect(ehStatusDeFunilValido("pausado")).toBe(false);
    expect(ehStatusDeFunilValido(null)).toBe(false);
    expect(ehStatusDeFunilValido(1)).toBe(false);
  });

  describe("quem atravessa a janela de 24h fechada", () => {
    it("o passo de WhatsApp com template aprovado", () => {
      expect(
        passoAtravessaJanelaFechada({
          channel: "whatsapp",
          templateName: "pronto_retirada"
        })
      ).toBe(true);
    });

    /*
     * O caso que a decisão de 2026-09-02 encerra: sem template, o passo não
     * sai — e o funil INTEIRO para, porque mandar o passo 4 para quem nunca
     * recebeu o 2 é pior do que não mandar nada.
     */
    it("o de WhatsApp sem template, NÃO", () => {
      expect(
        passoAtravessaJanelaFechada({ channel: "whatsapp", templateName: "" })
      ).toBe(false);
      expect(passoAtravessaJanelaFechada({ channel: "whatsapp" })).toBe(false);
    });

    /* SMS e e-mail não têm janela: ela não decide nada neles. */
    it("SMS e e-mail passam sempre", () => {
      expect(passoAtravessaJanelaFechada({ channel: "sms" })).toBe(true);
      expect(passoAtravessaJanelaFechada({ channel: "email" })).toBe(true);
    });
  });

  it("os motivos de parada têm frase própria", () => {
    expect(MOTIVO_DE_PARADA.respondeu).toBe("o cliente respondeu");
    expect(MOTIVO_DE_PARADA.janelaFechada).toBe("a janela de 24h fechou");
  });
});
