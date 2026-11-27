import { Op } from "sequelize";
import fs from "fs";

jest.mock("../../../libs/socket", () => ({ getIO: jest.fn() }));
jest.mock("../ShowServiceOrderService", () => jest.fn());
jest.mock("../ServiceOrderLogoService", () => ({
  resolveServiceOrderLogoPath: jest.fn(),
  resolveServiceOrderColor: jest.fn()
}));
jest.mock("../serviceOrderChecklist", () => ({
  ...jest.requireActual("../serviceOrderChecklist"),
  termoDeGarantia: jest.fn()
}));

import {
  normalizarTipoDeOs,
  ehTipoDeOs,
  paraBooleano,
  rotuloDoTipoDeOs
} from "../tipoDaOs";
import { buildServiceOrderWhere } from "../serviceOrderFilters";
import { pickWritable } from "../helpers";
import { renderServiceOrderPdf } from "../GenerateServiceOrderPdfService";

describe("tipo da O.S.", () => {
  it("só 'assistencia' e 'pelicula' valem; o resto cai em 'assistencia'", () => {
    expect(normalizarTipoDeOs("pelicula")).toBe("pelicula");
    expect(normalizarTipoDeOs("assistencia")).toBe("assistencia");
    for (const lixo of [undefined, null, "", "PELICULA", "película", 1, {}]) {
      expect(normalizarTipoDeOs(lixo)).toBe("assistencia");
    }
    expect(ehTipoDeOs("pelicula")).toBe(true);
    expect(ehTipoDeOs("x")).toBe(false);
  });

  it("rótulo para a tela", () => {
    expect(rotuloDoTipoDeOs("pelicula")).toBe("Película");
    expect(rotuloDoTipoDeOs(undefined)).toBe("Assistência técnica");
  });

  it("booleano só com o verdadeiro dito com todas as letras", () => {
    expect([true, "true", 1, "1"].map(paraBooleano)).toEqual([true, true, true, true]);
    expect([false, "false", 0, "0", "", null, undefined, "sim"].map(paraBooleano)).toEqual(
      Array(8).fill(false)
    );
  });

  it("kind, filmApplied e filmType são graváveis", () => {
    expect(
      pickWritable({ kind: "pelicula", filmApplied: true, filmType: "3D", number: 9 })
    ).toEqual({ kind: "pelicula", filmApplied: true, filmType: "3D" });
  });
});

describe("filtro por tipo", () => {
  it("sem tipo não filtra", () => {
    expect((buildServiceOrderWhere({ companyId: 1 }) as any).kind).toBeUndefined();
  });

  it("tipo conhecido filtra kind", () => {
    expect((buildServiceOrderWhere({ companyId: 1, tipo: "pelicula" }) as any).kind).toBe(
      "pelicula"
    );
  });

  it("tipo desconhecido é ignorado (não vira lista vazia)", () => {
    expect((buildServiceOrderWhere({ companyId: 1, tipo: "lixo" }) as any).kind).toBeUndefined();
  });

  it("convive com os outros filtros", () => {
    const where: any = buildServiceOrderWhere({
      companyId: 1,
      tipo: "assistencia",
      aguardandoPeca: "true",
      emAndamento: "true"
    });
    expect(where).toMatchObject({ companyId: 1, kind: "assistencia", needsPart: true });
    expect(where.status[Op.notIn]).toBeDefined();
  });
});

describe("PDF dos dois tipos", () => {
  const base = {
    number: 7,
    status: "aberto",
    createdAt: new Date(),
    customerName: "Maria",
    brand: "Apple",
    model: "iPhone 13",
    devicePassword: "1234",
    accessories: "capinha",
    checklist: JSON.stringify({ tela: "ok" }),
    entryNotes: "risco na traseira",
    entryPhotos: JSON.stringify(["nao-existe.jpg"]),
    items: [{ description: "Película 3D", quantity: 1, unitPrice: 50, total: 50 }]
  };

  it.each([
    ["película", { kind: "pelicula", filmType: "3D" }],
    ["assistência com película", { kind: "assistencia", filmApplied: true, filmType: "Vidro" }],
    ["assistência sem película", { kind: "assistencia", filmApplied: false }],
    ["O.S. antiga, sem kind", {}]
  ])("gera o PDF: %s", async (_nome, extra) => {
    const { filePath } = await renderServiceOrderPdf({ ...base, ...extra }, "Loja", null, "", null);
    const pdf = fs.readFileSync(filePath);
    expect(pdf.slice(0, 4).toString()).toBe("%PDF");
    fs.unlinkSync(filePath);
  });
});
