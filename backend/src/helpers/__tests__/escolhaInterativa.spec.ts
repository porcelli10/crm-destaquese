import {
  deveCairParaTexto,
  lerOpcoes,
  montarEscolhaInterativa
} from "../escolhaInterativa";

describe("lerOpcoes", () => {
  it("array, string JSON e lixo", () => {
    expect(lerOpcoes(["Jucati", "Lajedo"])).toEqual(["Jucati", "Lajedo"]);
    expect(lerOpcoes('["Jucati","Lajedo"]')).toEqual(["Jucati", "Lajedo"]);
    expect(lerOpcoes("Jucati")).toEqual([]);
    expect(lerOpcoes(undefined)).toEqual([]);
    expect(lerOpcoes({ a: 1 })).toEqual([]);
  });

  it("tira vazios e repetidos sem mexer na ordem", () => {
    expect(lerOpcoes([" Jupi ", "", "jupi", "Lajedo", null])).toEqual(["Jupi", "Lajedo"]);
  });
});

describe("montarEscolhaInterativa", () => {
  it("até 3 opções curtas = botões de resposta, ids sem número", () => {
    const i = montarEscolhaInterativa("Qual unidade fica melhor?", ["Jucati", "Lajedo", "Jupi"]);
    expect(i?.type).toBe("button");
    expect(i?.body.text).toBe("Qual unidade fica melhor?");
    expect(i?.action.buttons.map((b: any) => b.reply.title)).toEqual(["Jucati", "Lajedo", "Jupi"]);
    expect(i?.action.buttons.map((b: any) => b.reply.id)).toEqual(["escolha_a", "escolha_b", "escolha_c"]);
    for (const b of i?.action.buttons) expect(b.reply.id).not.toMatch(/\d/);
  });

  it("4 a 10 opções = lista", () => {
    const i = montarEscolhaInterativa("Qual unidade?", ["Savassi", "Centro", "Barreiro", "Pampulha", "Venda Nova"]);
    expect(i?.type).toBe("list");
    expect(i?.action.button).toBe("Escolher");
    expect(i?.action.sections[0].rows).toHaveLength(5);
  });

  it("opção com mais de 20 caracteres vai para a lista (até 24)", () => {
    const i = montarEscolhaInterativa("Qual?", ["Shopping Jardim Sul BH", "Centro"]);
    expect(i?.type).toBe("list");
  });

  it("não corta: título acima de 24 = texto normal", () => {
    expect(montarEscolhaInterativa("Qual?", ["Shopping Jardim Sul Belo Horizonte", "Centro"])).toBeNull();
  });

  it("menos de 2, mais de 10 ou sem texto = texto normal", () => {
    expect(montarEscolhaInterativa("Qual?", ["Centro"])).toBeNull();
    expect(montarEscolhaInterativa("Qual?", Array.from({ length: 11 }, (_, k) => `Loja ${k}`))).toBeNull();
    expect(montarEscolhaInterativa("  ", ["A", "B"])).toBeNull();
    expect(montarEscolhaInterativa("x".repeat(1025), ["A", "B"])).toBeNull();
  });
});

describe("deveCairParaTexto", () => {
  const erro = (code: number) => ({ response: { data: { error: { code } } } });
  it("só erro de formato", () => {
    expect(deveCairParaTexto(erro(100))).toBe(true);
    expect(deveCairParaTexto(erro(131009))).toBe(true);
    expect(deveCairParaTexto(erro(131000))).toBe(false); // pode ter entregue
    expect(deveCairParaTexto(erro(131047))).toBe(false); // janela: texto falharia igual
    expect(deveCairParaTexto(new Error("rede"))).toBe(false);
  });
});
