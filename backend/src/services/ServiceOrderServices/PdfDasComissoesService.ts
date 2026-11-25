import PDFDocument from "pdfkit";

import Company from "../../models/Company";
import { ListarComissoesService } from "./ComissaoDoTecnicoService";
import { resolveServiceOrderColor } from "./ServiceOrderLogoService";
import { coresDaOs } from "../../helpers/corDaOs";

/**
 * O relatório de comissões do período em PDF, para pagar o técnico e
 * arquivar. Transmitido direto na resposta (nada fica em public/): o destino
 * é o download de quem clicou. Os cabeçalhos só são montados por quem chama
 * DEPOIS de o período ser validado — ver o controller.
 */

const reais = (v: number) =>
  `R$ ${(Number(v) || 0).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;

const dataBr = (dia: string) => {
  const [a, m, d] = dia.split("-");
  return `${d}/${m}/${a}`;
};

const instanteBr = (d: Date | string | null) =>
  d
    ? new Date(d).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })
    : "";

const BASE: Record<string, string> = { servico: "Mão de obra", total: "Total" };

export const montarPdfDasComissoes = async (
  companyId: number,
  de: unknown,
  ate: unknown
): Promise<{ doc: PDFKit.PDFDocument; nomeDoArquivo: string }> => {
  const dados = await ListarComissoesService(companyId, de, ate);
  const empresa = await Company.findByPk(companyId, { attributes: ["name"] });
  const cores = coresDaOs(await resolveServiceOrderColor(companyId));

  const doc = new PDFDocument({ size: "A4", margin: 40 });
  const largura = doc.page.width - 80;

  doc.rect(0, 0, doc.page.width, 6).fill(cores.marca);
  doc.fillColor("#1A1A1A").font("Helvetica-Bold").fontSize(16).text("Comissão dos técnicos", 40, 30);
  doc
    .font("Helvetica")
    .fontSize(10)
    .fillColor("#555555")
    .text(`${empresa?.name || ""} · ${dataBr(dados.de)} a ${dataBr(dados.ate)}`);
  doc.moveDown(0.8);

  doc
    .font("Helvetica-Bold")
    .fontSize(11)
    .fillColor("#1A1A1A")
    .text(
      `Total: ${reais(dados.totais.valor)}   ·   Pago: ${reais(dados.totais.pago)}   ·   Em aberto: ${reais(dados.totais.pendente)}   ·   ${dados.totais.quantidade} O.S.`
    );
  doc.moveDown(1);

  if (!dados.tecnicos.length) {
    doc.font("Helvetica").fontSize(10).fillColor("#555555").text("Nenhuma comissão no período.");
  }

  const colunas = [
    { t: "O.S.", w: 45 },
    { t: "Concluída", w: 60 },
    { t: "Cliente", w: 120 },
    { t: "Base", w: 95 },
    { t: "%", w: 40 },
    { t: "Comissão", w: 70 },
    { t: "Situação", w: largura - 430 }
  ];

  const linha = (valores: string[], negrito = false, cor = "#1A1A1A") => {
    if (doc.y > doc.page.height - 70) doc.addPage();
    const y = doc.y;
    let x = 40;
    doc.font(negrito ? "Helvetica-Bold" : "Helvetica").fontSize(8.5).fillColor(cor);
    let altura = 0;
    valores.forEach((v, i) => {
      doc.text(v, x, y, { width: colunas[i].w - 4 });
      altura = Math.max(altura, doc.y - y);
      x += colunas[i].w;
    });
    doc.x = 40;
    doc.y = y + altura + 3;
  };

  dados.tecnicos.forEach(t => {
    if (doc.y > doc.page.height - 120) doc.addPage();
    doc.moveDown(0.3);
    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .fillColor(cores.texto)
      .text(`${t.nome} — ${reais(t.valor)}`, 40, doc.y);
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor("#555555")
      .text(
        `${t.quantidade} O.S. · base ${reais(t.base)} · pago ${reais(t.pago)} · em aberto ${reais(t.pendente)}`
      );
    doc.moveDown(0.3);
    linha(colunas.map(c => c.t), true, "#555555");
    t.ordens.forEach(o =>
      linha([
        String(o.numero),
        instanteBr(o.concluidaEm),
        o.cliente || "",
        `${BASE[o.baseTipo] || ""} ${reais(o.baseValor)}`,
        `${String(o.percentual).replace(".", ",")}%`,
        reais(o.valor),
        o.pagoEm ? `Pago ${instanteBr(o.pagoEm)}` : "Em aberto"
      ])
    );
    doc.moveDown(0.6);
  });

  const sem = dados.semComissao.semTecnico + dados.semComissao.semPercentual;
  if (sem) {
    doc.moveDown(0.5);
    doc
      .font("Helvetica")
      .fontSize(8.5)
      .fillColor("#8A5A00")
      .text(
        `${sem} O.S. concluída(s) no período sem comissão: ${dados.semComissao.semTecnico} sem técnico e ${dados.semComissao.semPercentual} com técnico sem % configurado.`,
        40,
        doc.y,
        { width: largura }
      );
  }

  doc.end();
  return {
    doc,
    nomeDoArquivo: `comissoes-${dados.de}-a-${dados.ate}.pdf`
  };
};
