import empresaDaListaDeUsuarios from "../empresaDaListaDeUsuarios";

describe("empresaDaListaDeUsuarios", () => {
  describe("quem não é super-admin fica na própria empresa", () => {
    it("ignora o companyId pedido na query", () => {
      expect(empresaDaListaDeUsuarios(9, 21, false)).toBe(21);
    });

    it("ignora inclusive quando o pedido vem como string", () => {
      expect(empresaDaListaDeUsuarios("9", 21, false)).toBe(21);
    });

    it("sem parâmetro nenhum, devolve a própria", () => {
      expect(empresaDaListaDeUsuarios(undefined, 21, false)).toBe(21);
    });
  });

  describe("super-admin", () => {
    it("alcança outra empresa quando pede de propósito", () => {
      expect(empresaDaListaDeUsuarios(9, 1, true)).toBe(9);
    });

    it("aceita o número em string, que é como a query string chega", () => {
      expect(empresaDaListaDeUsuarios("9", 1, true)).toBe(9);
    });

    it("sem parâmetro, continua na própria empresa", () => {
      expect(empresaDaListaDeUsuarios(undefined, 1, true)).toBe(1);
      expect(empresaDaListaDeUsuarios(null, 1, true)).toBe(1);
    });
  });

  /*
   * Valor malformado cai na própria empresa em vez de virar NaN. Num `where`
   * do Sequelize o NaN não estoura — devolve lista vazia —, e o super-admin
   * veria a equipe do cliente sumir sem nada ligando isso ao parâmetro.
   */
  describe("valor que não é um id cai na própria empresa", () => {
    it.each([
      ["texto", "abc"],
      ["vazio", ""],
      ["zero", 0],
      ["negativo", -3],
      ["fracionário", 1.5],
      ["objeto", {}],
    ])("%s", (_rotulo, valor) => {
      expect(empresaDaListaDeUsuarios(valor, 1, true)).toBe(1);
    });
  });
});
