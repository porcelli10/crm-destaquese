import { cifrar, decifrar } from "../segredoDeIntegracao";

/*
 * A env precisa existir ANTES do primeiro uso — a chave é lida na hora de
 * cifrar/decifrar, então basta estar posta aqui.
 */
beforeAll(() => {
  process.env.JWT_SECRET = "segredo-de-teste-para-a-cripto";
});

describe("segredoDeIntegracao", () => {
  it("decifrar volta exatamente ao texto original", () => {
    const senha = "Carlos2304@";
    expect(decifrar(cifrar(senha))).toBe(senha);
  });

  it("a mesma senha cifrada duas vezes dá valores diferentes (IV aleatório)", () => {
    // Sem isto, duas lojas com a mesma senha teriam o mesmo valor no banco, e
    // quem lesse o dump saberia disso. O IV por gravação é o que evita.
    const a = cifrar("igual");
    const b = cifrar("igual");
    expect(a).not.toBe(b);
    expect(decifrar(a)).toBe("igual");
    expect(decifrar(b)).toBe("igual");
  });

  it("o valor guardado não contém a senha em claro", () => {
    expect(cifrar("MinhaSenha123")).not.toContain("MinhaSenha123");
  });

  it("valor adulterado devolve null, não lixo (GCM autentica)", () => {
    const bom = cifrar("original");
    const ruim = bom.slice(0, -4) + "0000"; // mexe no fim da cifra
    expect(decifrar(ruim)).toBeNull();
  });

  it("valor sem formato devolve null", () => {
    expect(decifrar("abc")).toBeNull();
    expect(decifrar("")).toBeNull();
  });
});
