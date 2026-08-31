import { duracaoParaMs } from "../duracaoParaMs";

/*
 * A conversão existe para o cookie do refresh vencer JUNTO com o JWT que ele
 * carrega. O que se testa aqui é a fronteira: aceitar de menos deixa o cookie
 * sem prazo (a sessão morre ao fechar o navegador, o defeito de origem);
 * aceitar de mais grava um prazo que não é o do token, e aí ou o cookie
 * sobrevive ao JWT (`ERR_SESSION_EXPIRED` na renovação) ou o JWT sobrevive ao
 * cookie (não há por onde apresentá-lo). Os dois terminam deslogado.
 */
describe("duracaoParaMs", () => {
  it("lê as quatro unidades", () => {
    expect(duracaoParaMs("45s")).toBe(45 * 1000);
    expect(duracaoParaMs("15m")).toBe(15 * 60 * 1000);
    expect(duracaoParaMs("8h")).toBe(8 * 60 * 60 * 1000);
    expect(duracaoParaMs("30d")).toBe(30 * 24 * 60 * 60 * 1000);
  });

  it("aceita maiúscula e espaço em volta, que é como se digita numa variável de ambiente", () => {
    expect(duracaoParaMs(" 8H ")).toBe(8 * 60 * 60 * 1000);
    expect(duracaoParaMs("30D")).toBe(30 * 24 * 60 * 60 * 1000);
  });

  /*
   * Este é o teste que justifica a regra, e não uma formalidade.
   *
   * O `jsonwebtoken` lê a STRING "900" como 900 MILISSEGUNDOS (usa o `ms()`) e
   * o NÚMERO 900 como 900 SEGUNDOS. A mesma grafia querendo dizer coisas mil
   * vezes diferentes conforme o tipo. Recusando a string sem unidade não há
   * como as duas leituras discordarem — e discordar aqui significa cookie e
   * token com prazos diferentes por três ordens de grandeza.
   */
  it("recusa string SEM unidade, porque ali o jsonwebtoken diz outra coisa", () => {
    expect(duracaoParaMs("900")).toBeNull();
    expect(duracaoParaMs("0")).toBeNull();
  });

  it("lê número como SEGUNDOS, que é o que o jsonwebtoken faz com número", () => {
    expect(duracaoParaMs(900)).toBe(900 * 1000);
    expect(duracaoParaMs(1)).toBe(1000);
  });

  it("devolve null para o que não sabe ler, em vez de um zero com cara de duração", () => {
    expect(duracaoParaMs("")).toBeNull();
    expect(duracaoParaMs("   ")).toBeNull();
    expect(duracaoParaMs("8x")).toBeNull();
    expect(duracaoParaMs("1 day")).toBeNull();
    expect(duracaoParaMs("oito horas")).toBeNull();
    expect(duracaoParaMs("-5m")).toBeNull();
    expect(duracaoParaMs("0h")).toBeNull();
    expect(duracaoParaMs(0)).toBeNull();
    expect(duracaoParaMs(-1)).toBeNull();
    expect(duracaoParaMs(NaN)).toBeNull();
    expect(duracaoParaMs(undefined as unknown as string)).toBeNull();
    expect(duracaoParaMs(null as unknown as string)).toBeNull();
  });
});
