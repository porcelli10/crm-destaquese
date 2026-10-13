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

import { renderServiceOrderPdf } from "../GenerateServiceOrderPdfService";

const os = {
  number: 42,
  status: "aberto",
  createdAt: new Date(),
  customerName: "Maria",
  items: [{ description: "Tela", quantity: 1, unitPrice: 100, total: 100 }]
};

describe("PDF da O.S. com a cor da empresa", () => {
  it.each([[null], ["#FFE066"], ["#0B3D91"], ["lixo"]])(
    "gera o arquivo com a cor %s, com e sem logo",
    async cor => {
      for (const logo of [null, "/nao/existe.png"]) {
        const { filePath } = await renderServiceOrderPdf(os, "Loja", logo, "", cor);
        const pdf = fs.readFileSync(filePath);
        expect(pdf.slice(0, 4).toString()).toBe("%PDF");
        fs.unlinkSync(filePath);
      }
    }
  );
});
