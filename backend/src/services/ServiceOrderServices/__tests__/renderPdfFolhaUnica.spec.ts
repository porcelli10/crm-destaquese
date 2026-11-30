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
import { CHECKLIST_PADRAO, TERMO_PADRAO } from "../serviceOrderChecklist";

const pasta = path.resolve(__dirname, "..", "..", "..", "..", "public");
const foto = "teste-foto-folha-unica.png";
const origem = path.resolve(__dirname, "..", "..", "..", "..", "..", "frontend", "public", "og-image.png");

const paginas = (pdf: Buffer) =>
  (pdf.toString("latin1").match(/\/Type \/Page[^s]/g) || []).length;

const longo = (frase: string, vezes: number) => Array(vezes).fill(frase).join(" ");

// O pior caso que a tela deixa gravar: tudo preenchido e comprido, 20 itens,
// checklist inteiro, laudo e serviço, termo no teto (5.000) e a cláusula.
const osExagerada = {
  number: 123456,
  status: "aberto",
  createdAt: new Date(),
  customerName: longo("Maria Aparecida dos Santos", 6),
  customerPhone: "(11) 98765-4321",
  customerDocument: "123.456.789-00",
  customerEmail: "maria.aparecida.dos.santos.oliveira@exemplo.com.br",
  address: longo("Rua das Palmeiras, 1234, apto 56, Jardim Primavera,", 8),
  equipmentType: "Notebook",
  brand: "Dell",
  model: longo("Inspiron 15 3520", 10),
  color: "Prata",
  serialNumber: "SN-8H2K9L1-BR",
  accessories: longo("Carregador original, capa e mouse sem fio,", 20),
  condition: longo("Riscos na tampa e borracha faltando,", 15),
  reportedIssue: longo("Desliga sozinho depois de 20 minutos de uso e o teclado falha.", 60),
  diagnosis: longo("Pasta térmica ressecada e cooler sujo.", 30),
  solution: longo("Limpeza completa e troca da pasta térmica.", 30),
  entryNotes: longo("Tampa com riscos e um amassado leve no canto.", 30),
  checklist: JSON.stringify(Object.fromEntries(CHECKLIST_PADRAO.map(i => [i.key, "na"]))),
  deliveryForecast: new Date(),
  paymentMethod: "Cartão de crédito",
  installments: 12,
  warrantyDays: 90,
  discount: 10,
  totalValue: 990,
  items: Array.from({ length: 20 }, (_, i) => ({
    description: longo(`Peça número ${i + 1}`, 8),
    quantity: 1,
    unitPrice: 50,
    type: i % 2 ? "peca" : "servico"
  }))
};

describe("PDF da O.S. em folha única A4", () => {
  beforeAll(() => {
    fs.mkdirSync(pasta, { recursive: true });
    fs.copyFileSync(origem, path.join(pasta, foto));
  });
  afterAll(() => fs.unlinkSync(path.join(pasta, foto)));

  it("o pior caso continua numa página só, e sem fotos", async () => {
    const os = { ...osExagerada, entryPhotos: JSON.stringify(Array(8).fill(foto)) };
    const termo = longo(TERMO_PADRAO, 12).slice(0, 5000);
    for (const logo of [null, "/nao/existe.png"]) {
      const { filePath } = await renderServiceOrderPdf(os, "Dono - Loja Muito Comprida", logo, termo, "#FFE066", null, {
        folhaUnica: true,
        abandonoDias: 90
      });
      const pdf = fs.readFileSync(filePath);
      expect(pdf.slice(0, 4).toString()).toBe("%PDF");
      expect(paginas(pdf)).toBe(1);
      expect(pdf.toString("latin1")).not.toContain("/Subtype /Image");
      fs.unlinkSync(filePath);
    }
  });

  it("O.S. vazia e película também saem em uma página", async () => {
    for (const os of [
      { number: 1, status: "aberto", createdAt: new Date(), items: [] },
      { ...osExagerada, kind: "pelicula", filmType: "Vidro 3D" }
    ]) {
      const { filePath } = await renderServiceOrderPdf(os, "Loja", null, "", null, null, { folhaUnica: true });
      const pdf = fs.readFileSync(filePath);
      expect(paginas(pdf)).toBe(1);
      fs.unlinkSync(filePath);
    }
  });

  it("sem a opção, o PDF completo segue igual: quebra página e embute as fotos", async () => {
    const os = { ...osExagerada, entryPhotos: JSON.stringify([foto]) };
    const { filePath } = await renderServiceOrderPdf(os, "Loja", null, TERMO_PADRAO, null);
    const pdf = fs.readFileSync(filePath);
    expect(paginas(pdf)).toBeGreaterThan(1);
    expect(pdf.toString("latin1")).toContain("/Subtype /Image");
    fs.unlinkSync(filePath);
  });
});
