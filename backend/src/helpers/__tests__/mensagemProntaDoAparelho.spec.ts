import fs from "fs";
import XLSX from "xlsx";

import { lerPlanilhaDeAparelhos, mensagemPronta, parcelamento } from "../tabelaDeAparelhos";

const PLANILHA = "C:/Users/Fabio/OneDrive/Área de Trabalho/aparelhos novos e na troca.xlsx";

describe("mensagem pronta do aparelho", () => {
  it("preenche modelo, parcela e à vista sem deixar variável à mostra", () => {
    const t = mensagemPronta("A\n\n*📲 {{modelo}}*\n12x de {{parcela12}}\nÀ vista: {{avista}} {{nada}}", {
      modelo: "iPhone 14",
      capacidade: "128GB",
      avista: 2547,
      parcela12: 238.21
    });
    expect(t).toBe("A\n\n*📲 iPhone 14 128GB*\n12x de R$ 238,21\nÀ vista: R$ 2.547,00");
    expect(t).not.toMatch(/\u00a0/);
  });

  // A planilha real da Fast Buy Cell, quando estiver na máquina.
  (fs.existsSync(PLANILHA) ? it : it.skip)("monta a mensagem igual ao modelo da planilha", () => {
    const wb = XLSX.readFile(PLANILHA);
    const linhas: any[][] = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "" });
    const lida = lerPlanilhaDeAparelhos(linhas);
    const p12 = parcelamento(2547, lida.taxas).find(p => p.parcelas === 12)!;
    const msg = mensagemPronta(lida.mensagens.seminovo, {
      modelo: "iPhone 14",
      capacidade: "128GB",
      avista: 2547,
      parcela12: p12.parcela
    });
    expect(msg.startsWith("FAST BUY CELL | IPHONES SEMINOVOS\nConsulte as cores disponíveis\n\n*📲 iPhone 14 128GB*")).toBe(true);
    expect(msg).toContain("Parcelado em 12x de R$ 238,21\nOu com desconto à vista (pix/dinheiro): R$ 2.547,00");
    expect(msg).toContain("✅ 6 Meses de garantia pela Fast");
    expect(msg).toContain("Consulte o valor atualizado no dia da compra.");
    expect(lida.mensagens.lacrado).toContain("1 ano de garantia Apple");
    expect(lida.mensagens.lacrado).toContain("Leva e Traz Apple");
  });
});
