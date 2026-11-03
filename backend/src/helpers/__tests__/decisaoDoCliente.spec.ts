import { clienteDecidiu, falaDeAceite, falaDeRecusa } from "../decisaoDoCliente";

/*
 * Frases REAIS dos funis de orçamento de 28/10 a 02/11 (MessageFunnelRuns
 * 3224, 3361, 3530, 3463, 3447, 3515, 3490, 3251, 3400, 3652, 3295, 3376).
 */
describe("decisaoDoCliente", () => {
  it.each([
    "Pode realizar o serviço.",
    "Pode fazer",
    "Pode fazer   Consegue me entregar hoje?",
    "Vamos fazer ssim",
    "Ok. Vamos fazer assim",
    "vamos fazer no parcelado",
    "Eu vou passar ai",
    "Vou levar aí daqui a pouco",
    "Vou passar amanhã ou segunda pra buscar",
    "Ok. Irei buscar às 18h",
    "O meu aparelho já foi consertado e retirado.",
    "Já retirei o aparelho",
    "Fechado 🤝",
    "Tá fechado então",
    "Eu já paguei",
    "Manda o pix"
  ])("aceite: %s", frase => {
    expect(falaDeAceite(frase)).toBe(true);
  });

  it.each([
    "Não precisa, por enquanto vou deixar do jeito que está.",
    "Não vou fazer não, obrigado",
    "Desisti, pode cancelar",
    "não vou fazer agora"
  ])("recusa: %s", frase => {
    expect(falaDeRecusa(frase)).toBe(true);
    expect(falaDeAceite(frase)).toBe(false);
  });

  it.each([
    "E pode fazer um desconto aí ?",
    "Pode fazer por menos?",
    "Vou falar com os meus pais, e retorno",
    "Eita! Só pra trocar o vidro?",
    "Tem menor preço?",
    "Qual seria o valor mínimo avista?",
    "Vou fazer um orçamento em outro lugar",
    "mais caro que paguei",
    "Estou avaliando se vou fazer. Entro em contato. Obrigada",
    "Vou ver com o cliente primeiro se pode fazer o serviço tá bom",
    "Mas como faço pra pegar porque está fechado",
    "",
    null
  ])("NÃO decidiu: %s", frase => {
    expect(clienteDecidiu(frase)).toBe(false);
  });
});
