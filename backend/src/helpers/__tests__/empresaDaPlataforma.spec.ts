import {
  EMPRESA_DA_PLATAFORMA,
  nasceSuperAdmin
} from "../empresaDaPlataforma";

describe("empresaDaPlataforma", () => {
  it("a empresa da plataforma é a 1 — a do seed", () => {
    expect(EMPRESA_DA_PLATAFORMA).toBe(1);
  });

  describe("nasce super-admin", () => {
    it("usuário criado na empresa da plataforma por um super", () => {
      expect(nasceSuperAdmin(1, true)).toBe(true);
    });

    it("aceita o id em string, que é como ele chega do corpo da requisição", () => {
      expect(nasceSuperAdmin("1", true)).toBe(true);
    });
  });

  describe("não nasce super-admin", () => {
    it("em empresa de cliente, mesmo criado por um super", () => {
      expect(nasceSuperAdmin(2, true)).toBe(false);
      expect(nasceSuperAdmin(21, true)).toBe(false);
    });

    /*
     * O caso que fecha o `POST /auth/signup`: aquela rota chama o mesmo
     * controller SEM `isAuth` e lê o `companyId` do corpo. Sem esta condição,
     * o dia em que ela abrisse, qualquer um na internet viraria super-admin
     * mandando `companyId: 1`.
     */
    it("na empresa da plataforma, quando NÃO há um super por trás do pedido", () => {
      expect(nasceSuperAdmin(1, false)).toBe(false);
      expect(nasceSuperAdmin("1", false)).toBe(false);
    });

    it("sem empresa nenhuma", () => {
      expect(nasceSuperAdmin(undefined, true)).toBe(false);
      expect(nasceSuperAdmin(null, true)).toBe(false);
      expect(nasceSuperAdmin("", true)).toBe(false);
      expect(nasceSuperAdmin("   ", true)).toBe(false);
    });

    /*
     * `Number(true)` é 1: sem a régua de tipo, um `companyId: true` no corpo
     * da requisição concederia super-admin. O único erro possível nesta
     * função é para o lado caro, então ela recusa o que não é id.
     */
    it("com um valor que não é um id", () => {
      expect(nasceSuperAdmin(true, true)).toBe(false);
      expect(nasceSuperAdmin([1], true)).toBe(false);
      expect(nasceSuperAdmin({ companyId: 1 }, true)).toBe(false);
      expect(nasceSuperAdmin("1abc", true)).toBe(false);
    });
  });
});
