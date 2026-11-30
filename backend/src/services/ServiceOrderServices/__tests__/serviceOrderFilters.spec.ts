import { Op } from "sequelize";

import { buildServiceOrderWhere } from "../serviceOrderFilters";
import { STATUS_QUE_ENCERRAM } from "../serviceOrderStatus";

describe("buildServiceOrderWhere — emAndamento", () => {
  it("sem o parâmetro, não filtra status", () => {
    const where: any = buildServiceOrderWhere({ companyId: 1 });

    expect(where.status).toBeUndefined();
  });

  it("`emAndamento` exclui STATUS_QUE_ENCERRAM, a régua única", () => {
    const where: any = buildServiceOrderWhere({
      companyId: 1,
      contactId: 100,
      emAndamento: "true"
    });

    expect(where.status).toEqual({ [Op.notIn]: STATUS_QUE_ENCERRAM });
    expect(where.contactId).toBe(100);
    expect(where.companyId).toBe(1);
  });

  // A query string chega como texto, e `Boolean("false")` é true.
  it("só o \"true\" dito com todas as letras liga o filtro", () => {
    const where: any = buildServiceOrderWhere({
      companyId: 1,
      emAndamento: "false"
    });

    expect(where.status).toBeUndefined();
  });

  it("um `status` explícito vence o `emAndamento`", () => {
    const where: any = buildServiceOrderWhere({
      companyId: 1,
      emAndamento: true,
      status: "concluido"
    });

    expect(where.status).toEqual({ [Op.in]: ["concluido"] });
  });
});

describe("buildServiceOrderWhere — aguardandoPeca", () => {
  it("sem o parâmetro, não filtra needsPart", () => {
    const where: any = buildServiceOrderWhere({ companyId: 1 });

    expect(where.needsPart).toBeUndefined();
  });

  it("`aguardandoPeca` filtra needsPart = true", () => {
    const where: any = buildServiceOrderWhere({
      companyId: 1,
      aguardandoPeca: "true"
    });

    expect(where.needsPart).toBe(true);
  });

  // Mesmo cuidado do emAndamento: `Boolean("false")` é true.
  it("só o \"true\" dito com todas as letras liga o filtro", () => {
    const where: any = buildServiceOrderWhere({
      companyId: 1,
      aguardandoPeca: "false"
    });

    expect(where.needsPart).toBeUndefined();
  });
});

describe("buildServiceOrderWhere — busca por palavras (Rapha Tech, 2026-11-30)", () => {
  it("separa as palavras, sem acento e em minúsculas", () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { palavrasDaBusca } = require("../serviceOrderFilters");
    expect(palavrasDaBusca("  Câmera CANON   6D ")).toEqual(["camera", "canon", "6d"]);
    expect(palavrasDaBusca("OS #1079")).toEqual(["os", "1079"]);
    expect(palavrasDaBusca("- , .")).toEqual([]);
  });

  it("cada palavra vira uma condição (E entre palavras)", () => {
    const where: any = buildServiceOrderWhere({ companyId: 1, searchParam: "canon 6d" });
    const e = where[Op.and];
    expect(e).toHaveLength(2);
    // OU entre os campos de texto em cada palavra
    expect(e[0][Op.or].length).toBeGreaterThanOrEqual(10);
  });

  it("palavra só de dígitos também procura o número da O.S.", () => {
    const where: any = buildServiceOrderWhere({ companyId: 1, searchParam: "1079" });
    const alternativas = where[Op.and][0][Op.or];
    expect(alternativas).toContainEqual({ number: 1079 });
  });

  it("palavra com letras não procura número", () => {
    const where: any = buildServiceOrderWhere({ companyId: 1, searchParam: "d750" });
    const alternativas = where[Op.and][0][Op.or];
    expect(alternativas.some((a: any) => a.number !== undefined)).toBe(false);
  });

  it("busca vazia não filtra nada", () => {
    const where: any = buildServiceOrderWhere({ companyId: 1, searchParam: "   " });
    expect(where[Op.and]).toBeUndefined();
  });
});

describe("buildServiceOrderWhere — técnico e prazo", () => {
  // 2026-11-30 12:00 no Brasil = 15:00 UTC
  const agora = Date.parse("2026-11-30T15:00:00Z");

  it("tecnicoId filtra a bancada; 'nenhum' = sem técnico", () => {
    expect((buildServiceOrderWhere({ companyId: 1, tecnicoId: "354" }) as any).technicianId).toBe(354);
    expect((buildServiceOrderWhere({ companyId: 1, tecnicoId: "nenhum" }) as any).technicianId).toBeNull();
    expect((buildServiceOrderWhere({ companyId: 1, tecnicoId: "lixo" }) as any).technicianId).toBeUndefined();
  });

  it("vencido = previsão antes de hoje, só O.S. em andamento", () => {
    const where: any = buildServiceOrderWhere({ companyId: 1, prazo: "vencido", agora });
    expect(where.deliveryForecast).toEqual({ [Op.lt]: new Date("2026-11-30T00:00:00.000Z") });
    expect(where.status).toEqual({ [Op.notIn]: STATUS_QUE_ENCERRAM });
  });

  it("hoje e amanhã são o dia civil do Brasil", () => {
    const tarde = Date.parse("2026-12-01T01:30:00Z"); // 30/11 22:30 no Brasil
    const hoje: any = buildServiceOrderWhere({ companyId: 1, prazo: "hoje", agora: tarde });
    expect(hoje.deliveryForecast).toEqual({
      [Op.gte]: new Date("2026-11-30T00:00:00.000Z"),
      [Op.lt]: new Date("2026-12-01T00:00:00.000Z")
    });
    const amanha: any = buildServiceOrderWhere({ companyId: 1, prazo: "amanha", agora: tarde });
    expect(amanha.deliveryForecast[Op.gte]).toEqual(new Date("2026-12-01T00:00:00.000Z"));
  });

  it("status explícito vence o 'em andamento' do prazo", () => {
    const where: any = buildServiceOrderWhere({ companyId: 1, prazo: "vencido", status: "aprovado", agora });
    expect(where.status).toEqual({ [Op.in]: ["aprovado"] });
  });

  it("prazo desconhecido é ignorado", () => {
    const where: any = buildServiceOrderWhere({ companyId: 1, prazo: "ontem", agora });
    expect(where.deliveryForecast).toBeUndefined();
    expect(where.status).toBeUndefined();
  });
});
