import fs from "fs";
import path from "path";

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
import {
  aplicarTextos,
  APRESENTACAO_VAZIA,
  lerApresentacao,
  LIMITES,
  temApresentacao
} from "../../../helpers/apresentacaoDaLoja";

const imagem = path.resolve(
  __dirname, "..", "..", "..", "..", "..", "frontend", "public", "og-image.png"
);

const os = {
  number: 9,
  status: "concluido",
  createdAt: new Date(),
  customerName: "Maria",
  items: [{ description: "Tela", quantity: 1, unitPrice: 100, total: 100 }]
};

describe("apresentação da loja — regras", () => {
  it("lê JSON quebrado como vazio e corta os textos no teto", () => {
    expect(lerApresentacao("{quebrado")).toEqual(APRESENTACAO_VAZIA);
    const a = lerApresentacao({ text: "x".repeat(5000), title: "  Oi  " });
    expect(a.text.length).toBe(LIMITES.text);
    expect(a.title).toBe("Oi");
  });

  it("nome de arquivo com caminho é descartado", () => {
    expect(lerApresentacao({ facadeFile: "../../etc/passwd" }).facadeFile).toBeNull();
    expect(lerApresentacao({ ownerFile: "a/b.jpg" }).ownerFile).toBeNull();
    expect(lerApresentacao({ ownerFile: "os-owner-1-2.jpg" }).ownerFile).toBe("os-owner-1-2.jpg");
  });

  it("campo ausente não mexe no gravado, e as fotos não entram pelos textos", () => {
    const atual = { ...APRESENTACAO_VAZIA, title: "Antigo", facadeFile: "f.jpg" };
    const novo = aplicarTextos(atual, { text: "Novo", facadeFile: "outra.jpg" });
    expect(novo).toMatchObject({ title: "Antigo", text: "Novo", facadeFile: "f.jpg" });
  });

  it("vazio não gera seção", () => {
    expect(temApresentacao(APRESENTACAO_VAZIA)).toBe(false);
    expect(temApresentacao({ ...APRESENTACAO_VAZIA, text: "Somos..." })).toBe(true);
  });
});

describe("apresentação da loja no PDF", () => {
  it("embute fachada e responsável, e o texto aparece", async () => {
    const sem = await renderServiceOrderPdf(os, "Loja", null, "", null, null);
    const com = await renderServiceOrderPdf(os, "Loja", null, "", null, {
      title: "Sua assistencia de confianca",
      text: "Mais de 10 anos consertando com garantia.",
      ownerName: "Igor Silva",
      ownerRole: "Fundador",
      facadePath: imagem,
      ownerPath: imagem
    });
    const a = fs.readFileSync(sem.filePath);
    const b = fs.readFileSync(com.filePath);
    expect(b.slice(0, 4).toString()).toBe("%PDF");
    expect(b.length).toBeGreaterThan(a.length + 10000);
    expect(b.toString("latin1")).toContain("/Subtype /Image");
    fs.unlinkSync(sem.filePath);
    fs.unlinkSync(com.filePath);
  });

  it("foto que sumiu não derruba o PDF", async () => {
    const r = await renderServiceOrderPdf(os, "Loja", null, "", null, {
      title: "Oi",
      text: "Texto",
      ownerName: "Ana",
      ownerRole: "",
      facadePath: "/nao/existe.jpg",
      ownerPath: "/nao/existe2.jpg"
    });
    const pdf = fs.readFileSync(r.filePath);
    expect(pdf.slice(0, 4).toString()).toBe("%PDF");
    fs.unlinkSync(r.filePath);
  });
});
