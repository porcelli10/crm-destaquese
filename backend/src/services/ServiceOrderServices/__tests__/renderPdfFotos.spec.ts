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

import {
  fotosDaEntrada,
  renderServiceOrderPdf
} from "../GenerateServiceOrderPdfService";

const pasta = path.resolve(__dirname, "..", "..", "..", "..", "public");
const foto = "teste-foto-os-spec.png";
const origem = path.resolve(__dirname, "..", "..", "..", "..", "..", "frontend", "public", "og-image.png");

const os = (entryPhotos: any) => ({
  number: 7,
  status: "aberto",
  createdAt: new Date(),
  customerName: "Maria",
  items: [],
  entryPhotos
});

const paginas = (pdf: Buffer) =>
  (pdf.toString("latin1").match(/\/Type \/Page[^s]/g) || []).length;

describe("fotos da entrada no PDF da O.S.", () => {
  beforeAll(() => {
    fs.mkdirSync(pasta, { recursive: true });
    fs.copyFileSync(origem, path.join(pasta, foto));
  });
  afterAll(() => fs.unlinkSync(path.join(pasta, foto)));

  it("lê a lista e ignora lixo", () => {
    expect(fotosDaEntrada('["a.jpg", 3, ""]')).toEqual(["a.jpg"]);
    expect(fotosDaEntrada("nao é json")).toEqual([]);
    expect(fotosDaEntrada(null)).toEqual([]);
  });

  it("embute as fotos: o arquivo cresce com elas", async () => {
    const sem = await renderServiceOrderPdf(os(null), "Loja", null, "", null);
    const com = await renderServiceOrderPdf(
      os(JSON.stringify(Array(7).fill(foto))),
      "Loja",
      null,
      "",
      null
    );
    const a = fs.readFileSync(sem.filePath);
    const b = fs.readFileSync(com.filePath);
    expect(b.length).toBeGreaterThan(a.length + 10000);
    expect(b.toString("latin1")).toContain("/Subtype /Image");
    expect(paginas(b)).toBeGreaterThanOrEqual(paginas(a));
    fs.unlinkSync(sem.filePath);
    fs.unlinkSync(com.filePath);
  });

  it("foto que sumiu ou em WebP não derruba o PDF", async () => {
    const r = await renderServiceOrderPdf(
      os(JSON.stringify(["nao-existe.jpg", "x.webp", "../../etc/passwd"])),
      "Loja",
      null,
      "",
      null
    );
    const pdf = fs.readFileSync(r.filePath);
    expect(pdf.slice(0, 4).toString()).toBe("%PDF");
    expect(pdf.toString("latin1")).not.toContain("/Subtype /Image");
    fs.unlinkSync(r.filePath);
  });
});
