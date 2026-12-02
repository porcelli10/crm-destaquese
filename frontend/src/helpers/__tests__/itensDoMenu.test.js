import {
  GRUPOS_DO_MENU,
  ROTAS_DO_GRUPO,
  lerMenuOculto,
  serializarMenuOculto,
  todasOcultas,
} from "../itensDoMenu";

describe("itensDoMenu", () => {
  it("valor ausente ou ilegível não esconde nada", () => {
    expect(lerMenuOculto(undefined).size).toBe(0);
    expect(lerMenuOculto("não é json").size).toBe(0);
    expect(lerMenuOculto('{"a":1}').size).toBe(0);
  });

  it("Configurações nunca é escondida", () => {
    const ocultos = lerMenuOculto(JSON.stringify(["/settings", "/kanban"]));
    expect(ocultos.has("/settings")).toBe(false);
    expect(ocultos.has("/kanban")).toBe(true);
  });

  it("descarta o que não é rota", () => {
    expect([...lerMenuOculto(JSON.stringify([1, "kanban", "/pdv"]))]).toEqual(["/pdv"]);
  });

  it("grupo some só quando todas as rotas estão escondidas", () => {
    const rotas = ROTAS_DO_GRUPO.marketing;
    expect(todasOcultas(rotas, new Set(rotas.slice(1)))).toBe(false);
    expect(todasOcultas(rotas, new Set(rotas))).toBe(true);
    expect(todasOcultas(rotas, new Set())).toBe(false);
  });

  it("serializa ordenado e sem rota fixa", () => {
    expect(serializarMenuOculto(new Set(["/sms", "/settings", "/dre"]))).toBe('["/dre","/sms"]');
  });

  it("nenhuma rota repetida entre os itens", () => {
    const todas = GRUPOS_DO_MENU.flatMap((g) => g.itens.flatMap((i) => i.rotas));
    expect(new Set(todas).size).toBe(todas.length);
  });
});
