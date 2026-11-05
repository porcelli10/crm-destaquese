import PDFDocument from "pdfkit";

import AppError from "../../errors/AppError";
import Company from "../../models/Company";
import FiscalSetting from "../../models/FiscalSetting";
import ServiceInvoice from "../../models/ServiceInvoice";
import ServiceOrder from "../../models/ServiceOrder";
import textoParaPdf from "../../helpers/textoParaPdf";

/*
 * PDF da NFS-e, gerado pelo CRM a partir do que foi enviado e autorizado.
 *
 * NÃO é o DANFSe oficial: aquele é do portal. Este é um documento auxiliar
 * com o número, a chave de acesso e os valores — o que o cliente precisa para
 * conferir e consultar a nota oficial. Ele diz isso no rodapé, e homologação
 * e nota cancelada saem com a faixa em destaque, para nunca circularem como
 * nota válida.
 *
 * PDFKit e não puppeteer: a imagem node:20-alpine não tem Chromium.
 */

const dinheiro = (n: any) =>
  `R$ ${Number(n || 0).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;

const doXml = (xml: string | null | undefined, tag: string): string | null => {
  const achado = xml?.match(new RegExp(`<${tag}>([^<]*)</${tag}>`));
  return achado ? achado[1] : null;
};

const desescapar = (v: string | null) =>
  (v || "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");

const dataBr = (d: any) =>
  d
    ? new Date(new Date(d).getTime() - 3 * 3600 * 1000)
        .toISOString()
        .slice(0, 16)
        .replace("T", " ")
        .replace(/^(\d{4})-(\d{2})-(\d{2})/, "$3/$2/$1")
    : "—";

export const GerarPdfDaNfseService = async (
  notaId: number | string,
  companyId: number
): Promise<{ buffer: Buffer; nome: string }> => {
  const nota = await ServiceInvoice.findOne({ where: { id: notaId, companyId } });
  if (!nota) throw new AppError("Nota não encontrada.", 404);
  if (!["autorizada", "cancelada"].includes(nota.status)) {
    throw new AppError("Só nota autorizada tem PDF.");
  }

  const [empresa, cfg, os] = await Promise.all([
    Company.findByPk(companyId),
    FiscalSetting.findOne({ where: { companyId } }),
    nota.serviceOrderId
      ? ServiceOrder.findOne({ where: { id: nota.serviceOrderId, companyId } })
      : null
  ]);

  const descricao = desescapar(doXml(nota.dpsXml, "xDescServ"));
  const desconto = Number(doXml(nota.dpsXml, "vDescIncond") || 0);
  const bruto = Number(doXml(nota.dpsXml, "vServ") || nota.valorServico);
  const aliquota = doXml(nota.dpsXml, "pAliq");
  const codigoServico = doXml(nota.dpsXml, "cTribNac");

  const doc = new PDFDocument({ size: "A4", margin: 40 });
  const partes: Buffer[] = [];
  doc.on("data", (p: Buffer) => partes.push(p));
  const fim = new Promise<void>(resolve => doc.on("end", () => resolve()));

  const T = (v: any) => textoParaPdf(String(v ?? ""));
  const linha = (rotulo: string, valor: any) => {
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#555").text(T(rotulo));
    doc.font("Helvetica").fontSize(10).fillColor("#1A1A1A").text(T(valor || "—"));
    doc.moveDown(0.4);
  };
  const titulo = (texto: string) => {
    doc.moveDown(0.5);
    doc.font("Helvetica-Bold").fontSize(11).fillColor("#682EE3").text(T(texto));
    doc.moveTo(40, doc.y + 2).lineTo(555, doc.y + 2).strokeColor("#DDD").stroke();
    doc.moveDown(0.6);
  };

  doc.font("Helvetica-Bold").fontSize(16).fillColor("#1A1A1A")
    .text(T("NFS-e — Nota Fiscal de Serviço Eletrônica"));
  doc.font("Helvetica").fontSize(10).fillColor("#555")
    .text(T(`Número ${nota.numeroNfse || "—"} · DPS série ${nota.serie} nº ${nota.numeroDps}`));
  doc.text(T(`Autorizada em ${dataBr(nota.autorizadaEm)}`));

  const faixas: [string, string][] = [];
  if (nota.ambiente !== "producao") {
    faixas.push(["#455A64", "HOMOLOGAÇÃO — NOTA DE TESTE, SEM VALOR FISCAL"]);
  }
  if (nota.status === "cancelada") {
    faixas.push(["#C62828", `CANCELADA em ${dataBr(nota.canceladaEm)}`]);
  }
  faixas.forEach(([cor, texto]) => {
    doc.moveDown(0.5);
    const y = doc.y;
    doc.rect(40, y, 515, 22).fill(cor);
    doc.fillColor("#FFF").font("Helvetica-Bold").fontSize(11).text(T(texto), 48, y + 6);
    doc.y = y + 28;
    doc.x = 40;
  });

  titulo("Prestador do serviço");
  linha("Razão social", empresa?.name);
  linha("CNPJ", cfg?.cnpj?.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, "$1.$2.$3/$4-$5"));
  linha("Inscrição municipal", cfg?.inscricaoMunicipal);

  titulo("Tomador do serviço (cliente)");
  linha("Nome", nota.tomadorNome);
  linha("CPF/CNPJ", nota.tomadorDocumento || "Não identificado");
  linha("Endereço", os?.address);

  titulo("Serviço");
  linha("Descrição", descricao);
  linha("Código de tributação nacional", codigoServico);
  linha("Valor do serviço", dinheiro(bruto));
  if (desconto > 0) linha("Desconto", dinheiro(desconto));
  if (aliquota) linha("Alíquota do ISS", `${aliquota.replace(".", ",")}%`);
  doc.font("Helvetica-Bold").fontSize(13).fillColor("#1A1A1A")
    .text(T(`Valor líquido: ${dinheiro(nota.valorServico)}`));

  titulo("Chave de acesso");
  doc.font("Courier").fontSize(10).fillColor("#1A1A1A").text(T(nota.chaveAcesso || "—"));

  if (nota.status === "cancelada" && nota.motivoCancelamento) {
    titulo("Cancelamento");
    linha("Motivo", nota.motivoCancelamento);
  }

  doc.moveDown(1.5);
  doc.font("Helvetica").fontSize(8).fillColor("#777").text(
    T(
      "Documento auxiliar gerado pelo sistema a partir da nota autorizada. Não substitui o DANFSe oficial: a autenticidade se confere pela chave de acesso no Portal Nacional da NFS-e (www.nfse.gov.br)."
    )
  );

  doc.end();
  await fim;

  return {
    buffer: Buffer.concat(partes),
    nome: `NFSe-${nota.numeroNfse || nota.numeroDps}.pdf`
  };
};

export default GerarPdfDaNfseService;
