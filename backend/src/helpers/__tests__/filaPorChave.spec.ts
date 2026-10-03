import emFilaPorChave, { filasPendentes } from "../filaPorChave";

const esperar = (ms: number) => new Promise(r => setTimeout(r, ms));

describe("emFilaPorChave", () => {
  it("mesma chave: a segunda só começa quando a primeira termina", async () => {
    const ordem: string[] = [];

    const a = emFilaPorChave("contato-1", async () => {
      ordem.push("a:inicio");
      await esperar(30);
      ordem.push("a:fim");
    });
    const b = emFilaPorChave("contato-1", async () => {
      ordem.push("b:inicio");
    });

    await Promise.all([a, b]);
    expect(ordem).toEqual(["a:inicio", "a:fim", "b:inicio"]);
  });

  it("chaves diferentes rodam em paralelo", async () => {
    const ordem: string[] = [];

    const a = emFilaPorChave("contato-1", async () => {
      await esperar(30);
      ordem.push("a");
    });
    const b = emFilaPorChave("contato-2", async () => {
      ordem.push("b");
    });

    await Promise.all([a, b]);
    expect(ordem).toEqual(["b", "a"]);
  });

  it("a falha de uma tarefa não impede a seguinte, e chega a quem a chamou", async () => {
    const a = emFilaPorChave("contato-1", async () => {
      throw new Error("quebrou");
    });
    const b = emFilaPorChave("contato-1", async () => "segunda");

    await expect(a).rejects.toThrow("quebrou");
    await expect(b).resolves.toBe("segunda");
  });

  it("devolve o resultado da tarefa e não deixa chave pendurada", async () => {
    await expect(emFilaPorChave("contato-9", async () => 42)).resolves.toBe(42);
    await esperar(0);
    expect(filasPendentes()).toBe(0);
  });
});
