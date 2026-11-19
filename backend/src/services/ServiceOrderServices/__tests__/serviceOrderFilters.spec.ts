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
