/*
 * O número de destino de um template — a régua que impediu a conversa de rachar
 * em duas.
 *
 * O caso real que motivou (IBTECH, 2026-08-31): um atendente digitou
 * "994013297" no modal de Template. O CRM criou um CONTATO com esse número, a
 * Meta ENTREGOU assim mesmo (wamid com 559294013297, ack 3), e a resposta da
 * cliente caiu no contato de verdade, em outro atendimento. A loja mandou o
 * mesmo template três vezes achando que ninguém respondia, enquanto a cliente
 * escrevia 27 mensagens do outro lado.
 *
 * Os testes moram aqui e não junto de `comDdiDoBrasil` porque o que se afirma é
 * a DECISÃO deste controller: o que ele aceita, o que ele recusa, e que os dois
 * caminhos (painel e API externa) usam a mesma.
 */
import { numeroDeDestino } from "../numeroDeDestinoDoTemplate";
import AppError from "../../errors/AppError";

const recusa = (valor: unknown): AppError | null => {
  try {
    numeroDeDestino(valor);
    return null;
  } catch (erro) {
    return erro as AppError;
  }
};

describe("numeroDeDestino", () => {
  it("carimba o DDI 55 no celular com DDD e 9º dígito", () => {
    expect(numeroDeDestino("92994013297")).toBe("5592994013297");
  });

  it("carimba o DDI 55 no número de 10 dígitos", () => {
    expect(numeroDeDestino("9294013297")).toBe("559294013297");
  });

  it("não mexe em número que já tem o DDI", () => {
    expect(numeroDeDestino("559294013297")).toBe("559294013297");
    expect(numeroDeDestino("5592994013297")).toBe("5592994013297");
  });

  it("aceita o número formatado como a pessoa digita", () => {
    expect(numeroDeDestino("(92) 99401-3297")).toBe("5592994013297");
    expect(numeroDeDestino("+55 92 99401-3297")).toBe("5592994013297");
  });

  /*
   * O caso do defeito. Sem esta recusa nasce o contato-fantasma, e a Meta
   * entrega o template mesmo assim — o que torna o estrago invisível de fora.
   */
  it("RECUSA o número local sem DDD, que era o que criava o contato-fantasma", () => {
    const erro = recusa("994013297");
    expect(erro).toBeInstanceOf(AppError);
    expect(erro?.statusCode).toBe(400);
    expect(erro?.message).toContain("DDD");
  });

  it("recusa o número de 8 dígitos", () => {
    expect(recusa("94013297")).toBeInstanceOf(AppError);
  });

  it("recusa vazio, nulo e texto sem dígito", () => {
    expect(recusa("")).toBeInstanceOf(AppError);
    expect(recusa(null)).toBeInstanceOf(AppError);
    expect(recusa(undefined)).toBeInstanceOf(AppError);
    expect(recusa("liga pra mim")).toBeInstanceOf(AppError);
  });

  /*
   * "55" no começo é atalho de DDI e não de tamanho: sem o piso de 12 dígitos,
   * um "5512345" passaria só por começar com 55.
   */
  it("recusa número curto que apenas começa com 55", () => {
    expect(recusa("5512345")).toBeInstanceOf(AppError);
  });

  /*
   * A recusa é por TAMANHO, não por país: número estrangeiro já vem com DDI e
   * não pode ser barrado por não parecer brasileiro.
   */
  it("deixa passar número internacional já com DDI", () => {
    expect(numeroDeDestino("351912345678")).toBe("351912345678");
  });

  /*
   * O 9º dígito NÃO é decidido aqui — quem casa as duas grafias é o
   * `CreateOrUpdateContactService`, por `brazilianNumberVariants`. Uma segunda
   * régua divergiria dela, e o sintoma seria contato duplicado de novo.
   */
  it("não acrescenta nem remove o 9º dígito", () => {
    expect(numeroDeDestino("559294013297")).not.toContain("5592994013297");
    expect(numeroDeDestino("5592994013297")).toBe("5592994013297");
  });
});
