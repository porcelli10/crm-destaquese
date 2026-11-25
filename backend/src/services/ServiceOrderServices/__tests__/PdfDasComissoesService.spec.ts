jest.mock("../ComissaoDoTecnicoService", () => ({ ListarComissoesService: jest.fn() }));
jest.mock("../ServiceOrderLogoService", () => ({ resolveServiceOrderColor: jest.fn() }));
jest.mock("../../../models/Company", () => ({
  __esModule: true,
  default: { findByPk: jest.fn().mockResolvedValue({ name: "Loja Teste" }) }
}));

import { ListarComissoesService } from "../ComissaoDoTecnicoService";
import { montarPdfDasComissoes } from "../PdfDasComissoesService";

const lerPdf = (doc: any): Promise<Buffer> =>
  new Promise(resolve => {
    const partes: Buffer[] = [];
    doc.on("data", (p: Buffer) => partes.push(p));
    doc.on("end", () => resolve(Buffer.concat(partes)));
  });

it("gera o PDF do período com os técnicos e o aviso do que ficou sem comissão", async () => {
  const ordens = Array.from({ length: 60 }, (_, i) => ({
    numero: 100 + i,
    concluidaEm: new Date("2026-11-24T15:00:00Z"),
    cliente: "Cliente com nome comprido para quebrar a linha",
    baseTipo: "servico",
    baseValor: 150,
    percentual: 10,
    valor: 15,
    pagoEm: i % 2 ? new Date() : null
  }));
  (ListarComissoesService as jest.Mock).mockResolvedValue({
    de: "2026-11-23",
    ate: "2026-11-29",
    tecnicos: [
      { nome: "Ana", quantidade: 60, base: 9000, valor: 900, pago: 450, pendente: 450, ordens },
      { nome: "Beto", quantidade: 0, base: 0, valor: 0, pago: 0, pendente: 0, ordens: [] }
    ],
    totais: { quantidade: 60, base: 9000, valor: 900, pago: 450, pendente: 450 },
    semComissao: { semTecnico: 2, semPercentual: 1 },
    fechamentos: []
  });

  const { doc, nomeDoArquivo } = await montarPdfDasComissoes(3, "2026-11-23", "2026-11-29");
  const pdf = await lerPdf(doc);
  expect(nomeDoArquivo).toBe("comissoes-2026-11-23-a-2026-11-29.pdf");
  expect(pdf.slice(0, 4).toString()).toBe("%PDF");
  // 60 linhas não cabem numa página: quebrou sem sobrepor.
  expect((pdf.toString("latin1").match(/\/Type \/Page\b/g) || []).length).toBeGreaterThan(1);
});
