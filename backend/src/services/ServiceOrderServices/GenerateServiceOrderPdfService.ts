import fs from "fs";
import path from "path";
import PDFDocument from "pdfkit";
import { format } from "date-fns";
import ServiceOrder from "../../models/ServiceOrder";
import Company from "../../models/Company";
import { statusLabel } from "./serviceOrderStatus";
import { normalizarTipoDeOs } from "./tipoDaOs";
import { toNumber } from "./helpers";
import ShowServiceOrderService from "./ShowServiceOrderService";
import {
  resolveServiceOrderColor,
  resolveServiceOrderLogoPath
} from "./ServiceOrderLogoService";
import { coresDaOs } from "../../helpers/corDaOs";
import {
  CHECKLIST_PADRAO,
  parseChecklist,
  rotuloDoEstado,
  termoDeGarantia
} from "./serviceOrderChecklist";
import { logger } from "../../utils/logger";
import {
  ApresentacaoParaPdf,
  resolverApresentacaoParaPdf
} from "./ApresentacaoDaLojaService";

// PDFKit (JS puro) em vez do puppeteer que já existe no projeto: a imagem do
// backend é node:20-alpine e não tem Chromium — o puppeteer só é usado num
// caminho que não roda em produção.

const CREAM = "#F5F3EF";
const BORDER = "#E5E2DA";
const GRAY = "#666666";

// O PDF vai na raiz de public/ de propósito: quando ele é enviado ao cliente,
// a mensagem guarda só o basename do arquivo (mediaUrl) e o frontend monta
// `${BACKEND_URL}/public/<arquivo>`. Numa subpasta o link da mensagem quebra.
const pdfFolder = path.resolve(__dirname, "..", "..", "..", "public");

const formatMoney = (value: any): string => {
  const fixed = toNumber(value).toFixed(2);
  const [int, dec] = fixed.split(".");
  const withDots = int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `R$ ${withDots},${dec}`;
};

const formatDate = (value: any, withTime = true): string => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return format(date, withTime ? "dd/MM/yyyy HH:mm" : "dd/MM/yyyy");
};

const sanitize = (value: any): string => {
  if (value === null || value === undefined || value === "") return "-";
  return String(value);
};

/**
 * Quem assina a O.S. pela loja é o atendente, não o dono. As empresas são
 * cadastradas como "Dono - Loja" ("Daniel - Oficial TI"), então a linha de
 * assinatura leva só o que vem depois do primeiro " - ". Sem esse formato,
 * fica o nome como está.
 */
export const nomeDaLojaParaAssinatura = (nome?: string | null): string => {
  const texto = (nome || "").trim();
  if (!texto) return "Responsável técnico";
  const separador = texto.indexOf(" - ");
  if (separador === -1) return texto;
  return texto.slice(separador + 3).trim() || texto;
};

interface Response {
  filePath: string;
  fileName: string;
}

/** Os nomes de `entryPhotos` (JSON), sem quebrar com lixo. */
export const fotosDaEntrada = (bruto: any): string[] => {
  try {
    const lista = typeof bruto === "string" ? JSON.parse(bruto) : bruto;
    return Array.isArray(lista)
      ? lista.filter(f => typeof f === "string" && f.trim())
      : [];
  } catch (err) {
    return [];
  }
};

/**
 * Desenha as fotos em grade de três, cada uma encaixada na célula sem
 * distorcer.
 *
 * - **Só JPEG e PNG**: é o que o PDFKit embute. O upload já converte para JPEG,
 *   mas um arquivo antigo em WebP vira uma linha dizendo que ficou de fora, em
 *   vez de derrubar o PDF inteiro.
 * - **`basename`**: o nome vem do banco; sem ele um valor estranho escaparia da
 *   pasta de mídia.
 * - **Arquivo que sumiu do servidor é pulado** e contado no fim — o PDF da O.S.
 *   não pode deixar de sair por causa de uma foto.
 * - **O cursor do PDFKit não anda depois de `image`**: a altura da linha é
 *   somada em `doc.y` à mão, com quebra de página quando a linha não cabe.
 */
const desenharFotosDaEntrada = (
  doc: any,
  bruto: any,
  {
    left,
    pageWidth,
    sectionTitle
  }: { left: number; pageWidth: number; sectionTitle: (t: string) => void }
): void => {
  const nomes = fotosDaEntrada(bruto);
  if (!nomes.length) return;

  const caminhos = nomes
    .map(nome => path.join(pdfFolder, path.basename(nome)))
    .filter(caminho => /\.(jpe?g|png)$/i.test(caminho) && fs.existsSync(caminho));

  const faltando = nomes.length - caminhos.length;

  const colunas = 3;
  const espaco = 8;
  const largura = (pageWidth - espaco * (colunas - 1)) / colunas;
  const altura = largura * 0.75;

  if (doc.y > doc.page.height - (altura + 120)) doc.addPage();
  sectionTitle("Fotos do aparelho na entrada");

  let linhaY = doc.y;

  caminhos.forEach((caminho, indice) => {
    const coluna = indice % colunas;

    if (coluna === 0 && indice > 0) linhaY += altura + espaco;

    if (coluna === 0 && linhaY + altura > doc.page.height - 60) {
      doc.addPage();
      linhaY = doc.page.margins.top;
    }

    const x = left + coluna * (largura + espaco);

    try {
      doc
        .rect(x, linhaY, largura, altura)
        .lineWidth(0.5)
        .strokeColor(BORDER)
        .stroke();
      doc.image(caminho, x + 2, linhaY + 2, {
        fit: [largura - 4, altura - 4],
        align: "center",
        valign: "center"
      });
    } catch (err: any) {
      logger.warn(
        `[O.S.] não foi possível desenhar a foto ${path.basename(caminho)}: ${err?.message}`
      );
    }
  });

  doc.y = caminhos.length ? linhaY + altura + espaco : linhaY;

  if (faltando > 0) {
    doc
      .font("Helvetica")
      .fontSize(7.5)
      .fillColor(GRAY)
      .text(
        `${faltando} foto(s) não puderam ser incluídas (arquivo indisponível ou formato não suportado).`,
        left,
        doc.y,
        { width: pageWidth }
      );
  }

  doc.moveDown(0.5);
};

// A seção "apresentação da loja". Separada para o render ficar legível.
const desenharApresentacao = (
  doc: PDFKit.PDFDocument,
  a: ApresentacaoParaPdf,
  opcoes: { left: number; pageWidth: number; corDoTitulo: string; corDoFilete: string }
): void => {
  const { left, pageWidth, corDoTitulo, corDoFilete } = opcoes;
  const ALTURA_DA_FACHADA = 130;

  // Sem espaço para a faixa inteira, ela começa na página seguinte em vez de
  // ser partida ao meio.
  if (doc.y > doc.page.height - (ALTURA_DA_FACHADA + 90)) doc.addPage();

  doc.moveDown(0.8);
  const topo = doc.y;
  doc.rect(left, topo, pageWidth, 2).fill(corDoFilete);

  const y0 = topo + 12;
  const larguraDaFoto = a.facadePath ? Math.round(pageWidth * 0.42) : 0;
  const respiro = a.facadePath ? 16 : 0;
  const xTexto = left + larguraDaFoto + respiro;
  const larguraDoTexto = pageWidth - larguraDaFoto - respiro;
  let fundoDaFoto = y0;

  if (a.facadePath) {
    try {
      doc.image(a.facadePath, left, y0, {
        fit: [larguraDaFoto, ALTURA_DA_FACHADA],
        align: "center",
        valign: "center"
      });
      fundoDaFoto = y0 + ALTURA_DA_FACHADA;
    } catch (err) {
      logger.warn(`O.S.: não foi possível desenhar a fachada (${a.facadePath}): ${err}`);
    }
  }

  doc.y = y0;
  if (a.title) {
    doc
      .font("Helvetica-Bold")
      .fontSize(13)
      .fillColor(corDoTitulo)
      .text(a.title, xTexto, doc.y, { width: larguraDoTexto });
    doc.moveDown(0.3);
  }
  if (a.text) {
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor("#1A1A1A")
      .text(a.text, xTexto, doc.y, { width: larguraDoTexto, lineGap: 1.5 });
    doc.moveDown(0.6);
  }

  if (a.ownerPath || a.ownerName) {
    const yDono = doc.y;
    const TAM = 52;
    let xNome = xTexto;
    if (a.ownerPath) {
      try {
        doc.save();
        doc.circle(xTexto + TAM / 2, yDono + TAM / 2, TAM / 2).clip();
        doc.image(a.ownerPath, xTexto, yDono, { cover: [TAM, TAM], align: "center", valign: "center" });
        doc.restore();
        xNome = xTexto + TAM + 10;
      } catch (err) {
        doc.restore();
        logger.warn(`O.S.: não foi possível desenhar a foto do responsável (${a.ownerPath}): ${err}`);
      }
    }
    const larguraDoNome = larguraDoTexto - (xNome - xTexto);
    const yNome = a.ownerPath ? yDono + TAM / 2 - (a.ownerRole ? 11 : 6) : yDono;
    if (a.ownerName) {
      doc
        .font("Helvetica-Bold")
        .fontSize(10)
        .fillColor("#1A1A1A")
        .text(a.ownerName, xNome, yNome, { width: larguraDoNome });
    }
    if (a.ownerRole) {
      doc
        .font("Helvetica")
        .fontSize(8.5)
        .fillColor(GRAY)
        .text(a.ownerRole, xNome, doc.y, { width: larguraDoNome });
    }
    doc.y = Math.max(doc.y, a.ownerPath ? yDono + TAM : doc.y);
  }

  doc.y = Math.max(doc.y, fundoDaFoto) + 8;
  doc.x = left;
};

// Separado do service para poder ser exercitado sem banco.
export const renderServiceOrderPdf = async (
  serviceOrder: any,
  companyName: string,
  logoPath?: string | null,
  termo?: string,
  corDaMarca?: string | null,
  apresentacao?: ApresentacaoParaPdf | null
): Promise<Response> => {
  const company = { name: companyName };

  // A cor da empresa (padrão: o roxo). `MARCA` pinta a faixa e o filete;
  // `TEXTO_MARCA` é a mesma cor escurecida para ler sobre papel branco, e
  // `cores.sobreMarca` é o texto da faixa — branco ou tinta, o que contrastar.
  const cores = coresDaOs(corDaMarca);
  const MARCA = cores.marca;
  const TEXTO_MARCA = cores.texto;

  if (!fs.existsSync(pdfFolder)) {
    fs.mkdirSync(pdfFolder, { recursive: true });
    fs.chmodSync(pdfFolder, 0o777);
  }

  const orderNumber = String(serviceOrder.number).padStart(4, "0");
  // O.S. de película: o documento esconde o que é de conserto (checklist,
  // fotos, acessórios, defeito) — a numeração é a mesma das de assistência.
  const ehPelicula = normalizarTipoDeOs(serviceOrder.kind) === "pelicula";
  const tituloDoNumero = ehPelicula
    ? `Película Nº ${orderNumber}`
    : `O.S. Nº ${orderNumber}`;
  const fileName = `OS-${orderNumber}-${Date.now()}.pdf`;
  const filePath = path.resolve(pdfFolder, fileName);

  const doc = new PDFDocument({ size: "A4", margin: 40 });
  const stream = fs.createWriteStream(filePath);
  doc.pipe(stream);

  const pageWidth =
    doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const left = doc.page.margins.left;

  // ---------- Cabeçalho ----------
  //
  // Com logo da empresa, a faixa fica BRANCA e o roxo vira um filete embaixo.
  // Não é preferência: logo é arte de terceiro, quase sempre desenhada para
  // papel branco, e a maioria tem texto escuro. Sobre a faixa roxa sólida,
  // essa logo simplesmente sumiria — foi exatamente o que já aconteceu neste
  // projeto com a marca Destaque-se (ver CLAUDE.md).
  //
  // Sem logo, nada muda: segue a faixa roxa com o nome da empresa, como
  // sempre foi.
  const temLogo = Boolean(logoPath);
  const alturaCabecalho = 90;

  if (temLogo) {
    doc.rect(0, 0, doc.page.width, alturaCabecalho).fill("#FFFFFF");
    doc.rect(0, alturaCabecalho - 3, doc.page.width, 3).fill(MARCA);

    // `fit` preserva a proporção e nunca estoura a caixa, seja a arte
    // horizontal ou quadrada. A altura manda: 44px deixa respiro na faixa.
    try {
      // Sem `align`: o padrão do PDFKit já é encostar à esquerda, e o tipo da
      // biblioteca só aceita "center" | "right".
      doc.image(logoPath as string, left, 22, {
        fit: [190, 44],
        valign: "center"
      });
    } catch (err) {
      // Arquivo corrompido ou formato que o PDFKit não lê. A O.S. sai sem a
      // logo — deixar de emitir por causa da marca seria pior.
      logger.warn(
        `O.S.: não foi possível desenhar a logo (${logoPath}): ${err}`
      );
    }

    doc
      .fillColor("#1A1A1A")
      .fontSize(22)
      .font("Helvetica-Bold")
      .text(tituloDoNumero, left, 26, {
        width: pageWidth,
        align: "right"
      });

    doc
      .fillColor(GRAY)
      .fontSize(10)
      .font("Helvetica")
      .text(
        `Aberta em ${formatDate(
          serviceOrder.openedAt || serviceOrder.createdAt
        )}   ·   Situação: ${statusLabel(serviceOrder.status)}`,
        left,
        56,
        { width: pageWidth, align: "right" }
      );
  } else {
    doc.rect(0, 0, doc.page.width, alturaCabecalho).fill(MARCA);

    doc
      .fillColor(cores.sobreMarca)
      .fontSize(18)
      .font("Helvetica-Bold")
      // Largura limitada: o número da O.S. ocupa a direita da mesma linha.
      .text(company?.name || "Ordem de Serviço", left, 28, {
        width: pageWidth - 190,
        ellipsis: true,
        lineBreak: false
      });

    doc
      .fontSize(22)
      .text(`O.S. Nº ${orderNumber}`, left, 28, {
        width: pageWidth,
        align: "right"
      });

    doc
      .fontSize(10)
      .font("Helvetica")
      .text(
        `Aberta em ${formatDate(
          serviceOrder.openedAt || serviceOrder.createdAt
        )}`,
        left,
        58,
        { width: pageWidth }
      )
      .text(`Situação: ${statusLabel(serviceOrder.status)}`, left, 58, {
        width: pageWidth,
        align: "right"
      });
  }

  doc.y = 110;
  doc.fillColor("#000000");

  // ---------- Blocos ----------
  const sectionTitle = (title: string) => {
    if (doc.y > doc.page.height - 120) doc.addPage();
    doc
      .moveDown(0.6)
      .fillColor(TEXTO_MARCA)
      .font("Helvetica-Bold")
      .fontSize(11)
      .text(title.toUpperCase(), left, doc.y, { characterSpacing: 0.8 });

    const y = doc.y + 2;
    doc
      .moveTo(left, y)
      .lineTo(left + pageWidth, y)
      .lineWidth(1)
      .strokeColor(MARCA)
      .stroke();

    doc.moveDown(0.5).fillColor("#000000");
  };

  // Duas colunas de "rótulo: valor" para economizar página.
  const fieldRow = (
    fields: { label: string; value: any; full?: boolean }[]
  ) => {
    fields.forEach(field => {
      if (doc.y > doc.page.height - 90) doc.addPage();

      const width = field.full ? pageWidth : pageWidth / 2 - 10;

      doc
        .font("Helvetica")
        .fontSize(8)
        .fillColor(GRAY)
        .text(field.label.toUpperCase(), { width, continued: false });

      doc
        .font("Helvetica")
        .fontSize(10)
        .fillColor("#000000")
        .text(sanitize(field.value), { width });

      doc.moveDown(0.35);
    });
  };

  sectionTitle("Cliente");
  fieldRow([
    { label: "Nome", value: serviceOrder.customerName, full: true },
    { label: "Telefone", value: serviceOrder.customerPhone, full: true },
    { label: "CPF/CNPJ", value: serviceOrder.customerDocument, full: true },
    { label: "Endereço", value: serviceOrder.address, full: true }
  ]);

  sectionTitle("Equipamento");
  fieldRow(
    ehPelicula
      ? [
          { label: "Tipo", value: serviceOrder.equipmentType, full: true },
          { label: "Marca", value: serviceOrder.brand, full: true },
          { label: "Modelo", value: serviceOrder.model, full: true },
          { label: "Cor", value: serviceOrder.color, full: true }
        ]
      : [
          { label: "Tipo", value: serviceOrder.equipmentType, full: true },
          { label: "Marca", value: serviceOrder.brand, full: true },
          { label: "Modelo", value: serviceOrder.model, full: true },
          { label: "Cor", value: serviceOrder.color, full: true },
          { label: "Nº de série / IMEI", value: serviceOrder.serialNumber, full: true },
          { label: "Acessórios entregues", value: serviceOrder.accessories, full: true },
          { label: "Estado de conservação", value: serviceOrder.condition, full: true }
        ]
  );

  if (ehPelicula) {
    sectionTitle("Película");
    fieldRow([{ label: "Tipo de película", value: serviceOrder.filmType, full: true }]);
  } else {
    sectionTitle("Problema relatado");
    fieldRow([
      { label: "Descrição", value: serviceOrder.reportedIssue, full: true },
      {
        label: "Película aplicada",
        value: serviceOrder.filmApplied
          ? `Sim${serviceOrder.filmType ? ` (${serviceOrder.filmType})` : ""}`
          : "Não",
        full: true
      }
    ]);
  }

  if (serviceOrder.diagnosis) {
    sectionTitle("Laudo técnico");
    fieldRow([{ label: "Avaliação", value: serviceOrder.diagnosis, full: true }]);
  }

  if (serviceOrder.solution) {
    sectionTitle("Serviço executado");
    fieldRow([{ label: "Descrição", value: serviceOrder.solution, full: true }]);
  }

  // ---------- Orçamento ----------
  const items = serviceOrder.items || [];

  if (items.length) {
    sectionTitle("Orçamento");

    const cols = {
      desc: left,
      qty: left + pageWidth - 210,
      unit: left + pageWidth - 140,
      total: left + pageWidth - 70
    };

    const headerY = doc.y;
    doc.rect(left, headerY - 2, pageWidth, 16).fill(CREAM);

    doc
      .fillColor(GRAY)
      .font("Helvetica-Bold")
      .fontSize(8)
      .text("ITEM", cols.desc + 4, headerY + 2, { width: pageWidth - 220 })
      .text("QTD", cols.qty, headerY + 2, { width: 60, align: "right" })
      .text("UNIT.", cols.unit, headerY + 2, { width: 60, align: "right" })
      .text("TOTAL", cols.total, headerY + 2, { width: 66, align: "right" });

    doc.y = headerY + 20;

    let subtotal = 0;

    items.forEach(item => {
      if (doc.y > doc.page.height - 140) doc.addPage();

      const quantity = toNumber(item.quantity);
      const unitPrice = toNumber(item.unitPrice);
      const lineTotal = quantity * unitPrice;
      subtotal += lineTotal;

      const rowY = doc.y;
      const label =
        item.type === "peca" ? `${item.description} (peça)` : item.description;

      doc
        .fillColor("#000000")
        .font("Helvetica")
        .fontSize(9)
        .text(label, cols.desc + 4, rowY, { width: pageWidth - 220 });

      const textBottom = doc.y;

      doc
        .text(String(quantity).replace(".", ","), cols.qty, rowY, {
          width: 60,
          align: "right"
        })
        .text(formatMoney(unitPrice), cols.unit, rowY, {
          width: 60,
          align: "right"
        })
        .text(formatMoney(lineTotal), cols.total, rowY, {
          width: 66,
          align: "right"
        });

      doc.y = Math.max(textBottom, rowY + 12) + 3;

      doc
        .moveTo(left, doc.y - 2)
        .lineTo(left + pageWidth, doc.y - 2)
        .lineWidth(0.5)
        .strokeColor(BORDER)
        .stroke();
    });

    const totalsRow = (label: string, value: string, bold = false) => {
      const y = doc.y + 4;
      doc
        .font(bold ? "Helvetica-Bold" : "Helvetica")
        .fontSize(bold ? 12 : 9)
        .fillColor(bold ? TEXTO_MARCA : "#000000")
        .text(label, cols.unit - 90, y, { width: 150, align: "right" })
        .text(value, cols.total, y, { width: 66, align: "right" });
      doc.y = y + (bold ? 18 : 14);
    };

    totalsRow("Subtotal", formatMoney(subtotal));

    if (toNumber(serviceOrder.discount) > 0) {
      totalsRow("Desconto", `- ${formatMoney(serviceOrder.discount)}`);
    }

    totalsRow("TOTAL", formatMoney(serviceOrder.totalValue), true);
  }

  // ---------- Condições ----------
  sectionTitle("Condições");
  fieldRow([
    {
      label: "Previsão de entrega",
      value: serviceOrder.deliveryForecast
        ? formatDate(serviceOrder.deliveryForecast, false)
        : "-",
      full: true
    },
    {
      label: "Data de saída",
      value: serviceOrder.closedAt ? formatDate(serviceOrder.closedAt) : "-",
      full: true
    },
    {
      label: "Forma de pagamento",
      // Parcelas só fazem sentido no crédito; mostra "Crédito — 6x" quando há.
      value: (() => {
        const forma = serviceOrder.paymentMethod || "-";
        const ehCredito = /cr[ée]dito/i.test(forma);
        return ehCredito && serviceOrder.installments
          ? `${forma} — ${serviceOrder.installments}x`
          : forma;
      })(),
      full: true
    },
    {
      label: "Garantia",
      value: serviceOrder.warrantyDays
        ? `${serviceOrder.warrantyDays} dias a partir da entrega`
        : "-",
      full: true
    }
  ]);

  // ---------- Checklist de entrada ----------
  //
  // Só imprime o que foi preenchido. Uma tabela com dez "Não testado" numa
  // O.S. em que ninguém abriu o checklist não protege a loja de nada e ainda
  // ocupa meia página.
  const checklist = parseChecklist(serviceOrder.checklist);
  // Película não tem checklist de entrada: a tela nem o mostra.
  const preenchidos = ehPelicula
    ? []
    : CHECKLIST_PADRAO.filter(item => checklist[item.key]);

  if (preenchidos.length) {
    sectionTitle("Estado do aparelho na entrada");

    const colunas = 2;
    const largura = pageWidth / colunas;
    let linhaY = doc.y;

    preenchidos.forEach((item, indice) => {
      const coluna = indice % colunas;
      const x = left + coluna * largura;

      if (coluna === 0 && indice > 0) linhaY += 14;

      if (linhaY > doc.page.height - 140) {
        doc.addPage();
        linhaY = doc.y;
      }

      doc
        .font("Helvetica")
        .fontSize(8)
        .fillColor(GRAY)
        .text(item.label, x, linhaY, { width: largura - 60, continued: false });

      doc
        .font("Helvetica-Bold")
        .fontSize(8)
        .fillColor("#000000")
        .text(rotuloDoEstado(checklist[item.key]), x + largura - 60, linhaY, {
          width: 55,
          align: "right"
        });
    });

    doc.y = linhaY + 16;
  }

  // Observações da entrada.
  const observacoesDaEntrada = ehPelicula
    ? ""
    : (serviceOrder.entryNotes || "").trim();
  if (observacoesDaEntrada) {
    if (doc.y > doc.page.height - 160) doc.addPage();

    sectionTitle("Observações na entrada");

    doc
      .font("Helvetica")
      .fontSize(8)
      .fillColor("#000000")
      .text(observacoesDaEntrada, left, doc.y, { width: pageWidth });

    doc.moveDown(0.5);
  }

  // ---------- Fotos do aparelho na entrada ----------
  //
  // Elas ficavam só no painel, com medo do peso no WhatsApp do cliente. Mas a
  // tela já reduz cada foto no navegador (1280px, JPEG 0,8 — de 70 a 280 KB
  // medidos em produção), então cinco fotos somam pouco mais de 1 MB. E a foto
  // é justamente o registro do estado do aparelho que o termo assinado cobre.
  desenharFotosDaEntrada(doc, ehPelicula ? null : serviceOrder.entryPhotos, {
    left,
    pageWidth,
    sectionTitle
  });

  // ---------- Apresentação da loja ----------
  //
  // Foto da fachada, texto de venda e quem responde pela loja. Vem DEPOIS do
  // conteúdo da O.S. e antes do termo: o documento continua sendo o registro
  // do conserto, e a apresentação é o fechamento dele. Sem nada configurado,
  // a seção não existe.
  if (apresentacao) {
    desenharApresentacao(doc, apresentacao, {
      left,
      pageWidth,
      corDoTitulo: TEXTO_MARCA,
      corDoFilete: MARCA
    });
  }

  // ---------- Termo de garantia ----------
  if (termo) {
    if (doc.y > doc.page.height - 200) doc.addPage();

    sectionTitle("Termo de garantia");

    doc
      .font("Helvetica")
      .fontSize(7.5)
      .fillColor(GRAY)
      .text(termo, left, doc.y, { width: pageWidth, align: "justify" });

    doc.moveDown(0.5);
  }

  // ---------- Assinaturas ----------
  if (doc.y > doc.page.height - 130) doc.addPage();

  const signY = doc.page.height - 110;
  const signWidth = pageWidth / 2 - 20;

  doc
    .moveTo(left, signY)
    .lineTo(left + signWidth, signY)
    .lineWidth(0.5)
    .strokeColor("#000000")
    .stroke();

  doc
    .moveTo(left + pageWidth - signWidth, signY)
    .lineTo(left + pageWidth, signY)
    .stroke();

  doc
    .font("Helvetica")
    .fontSize(8)
    .fillColor(GRAY)
    .text("Assinatura do cliente", left, signY + 6, {
      width: signWidth,
      align: "center"
    })
    .text(
      nomeDaLojaParaAssinatura(company?.name),
      left + pageWidth - signWidth,
      signY + 6,
      { width: signWidth, align: "center" }
    )
    .text("Representante", left + pageWidth - signWidth, doc.y, {
      width: signWidth,
      align: "center"
    });

  doc.end();

  await new Promise<void>((resolve, reject) => {
    stream.on("finish", () => resolve());
    stream.on("error", reject);
  });

  return { filePath, fileName };
};

const GenerateServiceOrderPdfService = async (
  id: string | number,
  companyId: number
): Promise<Response> => {
  const serviceOrder = await ShowServiceOrderService(id, companyId);
  const company = await Company.findByPk(companyId);
  const logoPath = await resolveServiceOrderLogoPath(companyId);

  const termo = await termoDeGarantia(Number(companyId));
  const cor = await resolveServiceOrderColor(companyId);
  const apresentacao = await resolverApresentacaoParaPdf(Number(companyId));

  return renderServiceOrderPdf(
    serviceOrder,
    company?.name || "",
    logoPath,
    termo,
    cor,
    apresentacao
  );
};

export default GenerateServiceOrderPdfService;
