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
import { barrasCode128 } from "../../helpers/code128";
import {
  clausulaDeAbandono,
  diasDoAbandonoParaPdf,
  folhaUnicaLigada
} from "./pdfDaOsOpcoes";
import { formatarDiaGravado } from "./valoresDaOs";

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

/** Opções por empresa do PDF (ver `pdfDaOsOpcoes.ts`). Tudo desligado = PDF de sempre. */
export interface OpcoesDoRender {
  /** Folha única A4 (documento de entrada para assinar no balcão). */
  folhaUnica?: boolean;
  /** Dias do abandono quando a régua o tem ligado: imprime a cláusula de retirada. */
  abandonoDias?: number | null;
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

/**
 * Desenha o Code 128 de `texto` com o canto superior direito em (`direita`,
 * `topo`). Fundo branco por baixo (a zona de silêncio precisa ser clara para o
 * leitor). Devolve a largura usada, ou 0 quando o texto não cabe no Code 128.
 */
const desenharCodigoDeBarras = (
  doc: PDFKit.PDFDocument,
  texto: string,
  { direita, topo, altura, modulo }: { direita: number; topo: number; altura: number; modulo: number }
): number => {
  const codigo = barrasCode128(texto);
  if (!codigo) return 0;
  const largura = codigo.largura * modulo;
  const x0 = direita - largura;
  doc.rect(x0, topo, largura, altura).fill("#FFFFFF");
  codigo.barras.forEach(b => {
    doc.rect(x0 + b.x * modulo, topo, b.w * modulo, altura).fill("#000000");
  });
  return largura;
};

interface ContextoDaFolhaUnica {
  companyName: string;
  logoPath?: string | null;
  termo?: string;
  cores: ReturnType<typeof coresDaOs>;
  orderNumber: string;
  tituloDoNumero: string;
  ehPelicula: boolean;
  clausula: string;
}

/**
 * FOLHA ÚNICA A4 (2026-11-30, Rapha Tech item A16, opção `osPdfFolhaUnica`).
 *
 * O documento de entrada que o cliente assina no balcão, que precisa caber
 * SEMPRE numa página. Por isso tudo aqui é posicionado à mão e cada texto
 * livre tem teto de linhas (passou, termina em "…") — nada chama a quebra de
 * página automática do PDFKit:
 *
 * - **Rodapé fixo** no pé da folha: assinatura do cliente, a da loja e o
 *   quadro "Conferido por" (nome, data, rubrica/carimbo) de quem confere o
 *   aparelho na retirada.
 * - **Termos** ocupam o que sobra entre o corpo e o rodapé. A cláusula de
 *   retirada (abandono) vem antes e inteira; o termo da loja, se não couber,
 *   termina em "…".
 * - **Sem fotos**: elas já vão ao cliente separadas e, em miniatura, não
 *   provariam nada; com elas a folha única deixaria de ser única.
 * - **Orçamento e laudo** só entram se houver espaço, e a tabela mostra até
 *   6 itens ("… e mais N item(ns)") com o total.
 *
 * O PDF completo (com fotos, checklist em tabela e apresentação da loja)
 * continua sendo o padrão de quem não liga a opção.
 */
const desenharFolhaUnica = (
  doc: PDFKit.PDFDocument,
  so: any,
  ctx: ContextoDaFolhaUnica
): void => {
  const { cores, ehPelicula } = ctx;
  const MARCA = cores.marca;
  const TEXTO_MARCA = cores.texto;
  const M = doc.page.margins.left;
  const W = doc.page.width - M * 2;
  const FUNDO = doc.page.height - doc.page.margins.bottom;

  // Texto de UMA linha que termina em "…". `lineBreak: false` sozinho não
  // basta: com `width` o PDFKit quebra assim mesmo (o nome comprido do cliente
  // descia sobre o rodapé e empurrava o resto para uma 2ª página). A altura de
  // uma linha é o que de fato corta. Lê o tamanho da fonte já escolhida.
  const umaLinha = () => ({
    lineBreak: false,
    ellipsis: true,
    height: doc.currentLineHeight(true) + 0.5
  });

  // ---------- Cabeçalho: marca à esquerda, número e código de barras à direita ----------
  //
  // Sempre branco (com o filete da marca): o código de barras precisa de fundo
  // claro para o leitor, e a faixa colorida do PDF completo o engoliria.
  const ALTURA_CAB = 72;
  const LARGURA_DIREITA = 210;
  doc.rect(0, ALTURA_CAB - 3, doc.page.width, 3).fill(MARCA);

  let desenhouLogo = false;
  if (ctx.logoPath) {
    try {
      doc.image(ctx.logoPath, M, 14, { fit: [180, 38], valign: "center" });
      desenhouLogo = true;
    } catch (err) {
      logger.warn(`O.S.: não foi possível desenhar a logo (${ctx.logoPath}): ${err}`);
    }
  }
  if (!desenhouLogo) {
    doc
      .font("Helvetica-Bold")
      .fontSize(15)
      .fillColor(TEXTO_MARCA)
      .text(ctx.companyName || "Ordem de Serviço", M, 22, {
        width: W - LARGURA_DIREITA - 10,
        ellipsis: true,
        ...umaLinha()
      });
  }
  doc
    .font("Helvetica")
    .fontSize(7.5)
    .fillColor(GRAY)
    .text(
      `Aberta em ${formatDate(so.openedAt || so.createdAt)}   ·   Situação: ${statusLabel(so.status)}`,
      M,
      56,
      { width: W - LARGURA_DIREITA - 10, ...umaLinha() }
    );

  doc
    .font("Helvetica-Bold")
    .fontSize(16)
    .fillColor("#1A1A1A")
    .text(ctx.tituloDoNumero, M + W - LARGURA_DIREITA, 12, {
      width: LARGURA_DIREITA,
      align: "right",
      ...umaLinha()
    });
  // O número sem os zeros da esquerda: é o que o campo Bipar procura (a
  // etiqueta 40×25 mm faz igual).
  desenharCodigoDeBarras(doc, String(Number(so.number) || ctx.orderNumber), {
    direita: M + W,
    topo: 34,
    altura: 26,
    modulo: 1.1
  });

  // ---------- Peças do layout ----------
  const titulo = (texto: string, x: number, y: number, largura: number): number => {
    doc
      .font("Helvetica-Bold")
      .fontSize(7.5)
      .fillColor(TEXTO_MARCA)
      .text(texto.toUpperCase(), x, y, { width: largura, characterSpacing: 0.6, ...umaLinha() });
    doc
      .moveTo(x, y + 10)
      .lineTo(x + largura, y + 10)
      .lineWidth(0.6)
      .strokeColor(MARCA)
      .stroke();
    return y + 14;
  };

  // "RÓTULO valor" numa linha (ou até `linhas`), o valor terminando em "…".
  const TAM = 8.5;
  const linha = (
    rotulo: string,
    valor: any,
    x: number,
    y: number,
    largura: number,
    linhas = 1
  ): number => {
    doc.font("Helvetica-Bold").fontSize(6.5).fillColor(GRAY);
    const r = `${rotulo.toUpperCase()}  `;
    const wr = doc.widthOfString(r);
    doc.text(r, x, y + 1.5, { ...umaLinha() });
    doc.font("Helvetica").fontSize(TAM).fillColor("#000000");
    const texto = sanitize(valor);
    const larguraValor = Math.max(20, largura - wr);
    if (linhas <= 1) {
      doc.text(texto, x + wr, y, { width: larguraValor, ...umaLinha(), height: 11 });
      return y + 11.5;
    }
    const alturaLinha = doc.currentLineHeight(true);
    const teto = alturaLinha * linhas + 1;
    const real = Math.min(doc.heightOfString(texto, { width: larguraValor }), teto);
    doc.text(texto, x + wr, y, { width: larguraValor, height: teto, ellipsis: true });
    return y + Math.max(real, 11) + 0.5;
  };

  // Texto corrido com teto de linhas.
  const bloco = (
    texto: string,
    x: number,
    y: number,
    largura: number,
    linhas: number,
    tam = TAM,
    fonte = "Helvetica"
  ): number => {
    doc.font(fonte).fontSize(tam).fillColor("#000000");
    const alturaLinha = doc.currentLineHeight(true);
    const teto = alturaLinha * linhas + 1;
    const real = Math.min(doc.heightOfString(texto, { width: largura }), teto);
    doc.text(texto, x, y, { width: largura, height: teto, ellipsis: true });
    return y + real + 1;
  };

  // ---------- Rodapé fixo (calculado antes: o corpo para acima dele) ----------
  const ALTURA_RODAPE = 78;
  const topoRodape = FUNDO - ALTURA_RODAPE;
  // O corpo deixa ao menos isto para a cláusula/termos.
  const limiteDoCorpo = topoRodape - 44;

  // ---------- Corpo ----------
  const GAP = 14;
  const meia = (W - GAP) / 2;
  let y = ALTURA_CAB + 10;

  // Cliente | Equipamento
  let yE = titulo("Cliente", M, y, meia);
  yE = linha("Nome", so.customerName, M, yE, meia);
  yE = linha("Telefone", so.customerPhone, M, yE, meia);
  yE = linha("CPF/CNPJ", so.customerDocument, M, yE, meia);
  if (so.customerEmail) yE = linha("E-mail", so.customerEmail, M, yE, meia);
  yE = linha("Endereço", so.address, M, yE, meia, 2);

  const xD = M + meia + GAP;
  let yD = titulo("Equipamento", xD, y, meia);
  yD = linha("Tipo", so.equipmentType, xD, yD, meia);
  yD = linha("Marca", so.brand, xD, yD, meia);
  yD = linha("Modelo", so.model, xD, yD, meia);
  yD = linha("Cor", so.color, xD, yD, meia);
  yD = ehPelicula
    ? linha("Película", so.filmType, xD, yD, meia)
    : linha("Nº de série / IMEI", so.serialNumber, xD, yD, meia);

  y = Math.max(yE, yD) + 6;

  if (!ehPelicula) {
    // Acessórios
    y = titulo("Acessórios entregues", M, y, W);
    y = bloco(sanitize(so.accessories), M, y, W, 2) + 5;

    // Estado na entrada: conservação, checklist preenchido e observações.
    y = titulo("Estado do aparelho na entrada", M, y, W);
    const checklist = parseChecklist(so.checklist);
    const preenchidos = CHECKLIST_PADRAO.filter(item => checklist[item.key]);
    const notas = (so.entryNotes || "").trim();
    if (so.condition) y = linha("Conservação", so.condition, M, y, W, 2);
    if (preenchidos.length) {
      // Três colunas: em quatro, "Alto-falante e microfone" e "Sinais de reparo
      // anterior" terminavam em "…".
      const COLS = 3;
      const larguraCel = W / COLS;
      preenchidos.forEach((item, i) => {
        const x = M + (i % COLS) * larguraCel;
        const yl = y + Math.floor(i / COLS) * 10;
        doc
          .font("Helvetica")
          .fontSize(7)
          .fillColor(GRAY)
          .text(item.label, x, yl, { width: larguraCel - 62, ...umaLinha() });
        doc
          .font("Helvetica-Bold")
          .fontSize(7)
          .fillColor("#000000")
          // 54 pt: "Não testado" cabe numa linha só.
          .text(rotuloDoEstado(checklist[item.key]), x + larguraCel - 62, yl, {
            width: 54,
            align: "right",
            ...umaLinha()
          });
      });
      y += Math.ceil(preenchidos.length / COLS) * 10 + 2;
    }
    if (notas) y = linha("Observações", notas, M, y, W, 3);
    if (!so.condition && !preenchidos.length && !notas) y = bloco("-", M, y, W, 1);
    y += 5;

    // Defeito
    y = titulo("Defeito relatado", M, y, W);
    y = bloco(sanitize(so.reportedIssue), M, y, W, 6) + 5;
  }

  // Prazos e condições: uma linha, três colunas.
  y = titulo("Prazos e condições", M, y, W);
  const terco = (W - GAP * 2) / 3;
  const forma = so.paymentMethod || "-";
  const pagamento =
    /cr[ée]dito/i.test(forma) && so.installments ? `${forma} — ${so.installments}x` : forma;
  linha(
    "Previsão de entrega",
    so.deliveryForecast ? formatarDiaGravado(so.deliveryForecast) || "-" : "-",
    M,
    y,
    terco
  );
  linha("Garantia", so.warrantyDays ? `${so.warrantyDays} dias da entrega` : "-", M + terco + GAP, y, terco);
  y = linha("Pagamento", pagamento, M + (terco + GAP) * 2, y, terco) + 5;

  // Laudo e serviço (lado a lado quando os dois existem), se couber.
  const laudos = [
    so.diagnosis ? { t: "Laudo técnico", v: String(so.diagnosis) } : null,
    so.solution ? { t: "Serviço executado", v: String(so.solution) } : null
  ].filter(Boolean) as { t: string; v: string }[];
  if (laudos.length && y + 40 < limiteDoCorpo) {
    const largura = laudos.length === 2 ? meia : W;
    let fundo = y;
    laudos.forEach((l, i) => {
      const x = M + i * (meia + GAP);
      const yt = titulo(l.t, x, y, largura);
      fundo = Math.max(fundo, bloco(l.v, x, yt, largura, 3));
    });
    y = fundo + 5;
  }

  // Orçamento compacto, se couber (até 6 itens + linha do total).
  const items = so.items || [];
  if (items.length && y + 48 < limiteDoCorpo) {
    y = titulo("Orçamento", M, y, W);
    const cabem = Math.max(1, Math.min(6, Math.floor((limiteDoCorpo - y - 24) / 10)));
    const mostrar = items.length > cabem ? items.slice(0, cabem - 1) : items;
    const xQtd = M + W - 170;
    const xUnit = M + W - 115;
    const xTot = M + W - 55;
    let subtotal = 0;
    items.forEach((item: any) => {
      subtotal += toNumber(item.quantity) * toNumber(item.unitPrice);
    });
    doc.font("Helvetica").fontSize(7.5).fillColor("#000000");
    mostrar.forEach((item: any) => {
      const qtd = toNumber(item.quantity);
      const unit = toNumber(item.unitPrice);
      const rotulo = item.type === "peca" ? `${item.description} (peça)` : item.description;
      doc.text(sanitize(rotulo), M, y, { width: xQtd - M - 8, ...umaLinha() });
      doc.text(`${String(qtd).replace(".", ",")}x`, xQtd, y, { width: 45, align: "right", ...umaLinha() });
      doc.text(formatMoney(unit), xUnit, y, { width: 55, align: "right", ...umaLinha() });
      doc.text(formatMoney(qtd * unit), xTot, y, { width: 55, align: "right", ...umaLinha() });
      y += 10;
    });
    if (items.length > mostrar.length) {
      const resto = items.length - mostrar.length;
      doc
        .fillColor(GRAY)
        .text(`… e mais ${resto} item(ns)`, M, y, { width: W, ...umaLinha() });
      y += 10;
    }
    const partes = [`Subtotal ${formatMoney(subtotal)}`];
    if (toNumber(so.discount) > 0) partes.push(`Desconto - ${formatMoney(so.discount)}`);
    doc
      .font("Helvetica-Bold")
      .fontSize(8.5)
      .fillColor(TEXTO_MARCA)
      .text(`${partes.join("   ·   ")}   ·   TOTAL ${formatMoney(so.totalValue)}`, M, y + 1, {
        width: W,
        align: "right",
        ...umaLinha()
      });
    y += 16;
  }

  // ---------- Termos: o que sobra até o rodapé ----------
  const termo = (ctx.termo || "").trim();
  if (termo || ctx.clausula) {
    y = titulo(termo ? "Termos e condições" : "Retirada", M, y, W);
    // A cláusula de retirada vem primeiro e em negrito: é a regra que o
    // cliente precisa ver, e não pode ser a parte cortada pelo "…".
    if (ctx.clausula) y = bloco(ctx.clausula, M, y, W, 2, 7, "Helvetica-Bold") + 2;
    if (termo) {
      doc.font("Helvetica").fontSize(6.5).fillColor(GRAY);
      const espaco = topoRodape - 8 - y;
      if (espaco >= 8) {
        doc.text(termo, M, y, { width: W, height: espaco, ellipsis: true, align: "justify" });
      } else {
        logger.warn(`O.S. ${ctx.orderNumber}: folha única sem espaço para o termo de garantia`);
      }
    }
  }

  // ---------- Rodapé: assinaturas e "Conferido por" ----------
  const COL = (W - 24) / 3;
  const ySign = topoRodape + 46;
  const assinatura = (x: number, linha1: string, linha2: string) => {
    doc.moveTo(x, ySign).lineTo(x + COL, ySign).lineWidth(0.5).strokeColor("#000000").stroke();
    doc
      .font("Helvetica")
      .fontSize(7.5)
      .fillColor(GRAY)
      .text(linha1, x, ySign + 4, { width: COL, align: "center", ...umaLinha() })
      .text(linha2, x, ySign + 14, { width: COL, align: "center", ...umaLinha() });
  };
  assinatura(M, "Assinatura do cliente", so.customerName || "");
  assinatura(M + COL + 12, nomeDaLojaParaAssinatura(ctx.companyName), "Representante");

  // Quadro de quem confere o aparelho na RETIRADA (carimbo/rubrica).
  const xBox = M + (COL + 12) * 2;
  doc.roundedRect(xBox, topoRodape, COL, ALTURA_RODAPE - 2, 4).lineWidth(0.8).strokeColor(MARCA).stroke();
  doc
    .font("Helvetica-Bold")
    .fontSize(7.5)
    .fillColor(TEXTO_MARCA)
    .text("CONFERIDO POR (RETIRADA)", xBox + 8, topoRodape + 6, {
      width: COL - 16,
      characterSpacing: 0.4,
      ...umaLinha()
    });
  const campoDoQuadro = (rotulo: string, yl: number, valor?: string) => {
    doc
      .font("Helvetica")
      .fontSize(7.5)
      .fillColor(GRAY)
      .text(rotulo, xBox + 8, yl - 8, { ...umaLinha() });
    const xl = xBox + 8 + doc.widthOfString(rotulo) + 4;
    doc.moveTo(xl, yl).lineTo(xBox + COL - 8, yl).lineWidth(0.5).strokeColor("#999999").stroke();
    if (valor) {
      doc
        .font("Helvetica")
        .fontSize(7.5)
        .fillColor("#000000")
        .text(valor, xl + 2, yl - 8.5, { width: xBox + COL - 10 - xl, ...umaLinha() });
    }
  };
  // Já conferida no sistema: o quadro sai preenchido (a rubrica continua à mão).
  const conferente = so.conferidoPor?.name || "";
  campoDoQuadro("Nome:", topoRodape + 32, conferente);
  campoDoQuadro(
    "Data:",
    topoRodape + 50,
    so.conferidoEm ? formatDate(so.conferidoEm, false) : "      /      /"
  );
  campoDoQuadro("Rubrica / carimbo:", topoRodape + 68);
};

// Separado do service para poder ser exercitado sem banco.
export const renderServiceOrderPdf = async (
  serviceOrder: any,
  companyName: string,
  logoPath?: string | null,
  termo?: string,
  corDaMarca?: string | null,
  apresentacao?: ApresentacaoParaPdf | null,
  opcoes: OpcoesDoRender = {}
): Promise<Response> => {
  const company = { name: companyName };
  const clausula = clausulaDeAbandono(opcoes.abandonoDias);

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

  // A folha única usa margem menor (28 pt ≈ 1 cm) para caber numa página.
  const doc = new PDFDocument({ size: "A4", margin: opcoes.folhaUnica ? 28 : 40 });
  const stream = fs.createWriteStream(filePath);
  doc.pipe(stream);

  const fechar = async (): Promise<Response> => {
    doc.end();
    await new Promise<void>((resolve, reject) => {
      stream.on("finish", () => resolve());
      stream.on("error", reject);
    });
    return { filePath, fileName };
  };

  if (opcoes.folhaUnica) {
    desenharFolhaUnica(doc, serviceOrder, {
      companyName,
      logoPath,
      termo,
      cores,
      orderNumber,
      tituloDoNumero,
      ehPelicula,
      clausula
    });
    return fechar();
  }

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
        ? formatarDiaGravado(serviceOrder.deliveryForecast) || "-"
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
  //
  // A cláusula de retirada (abandono) só existe quando a régua de lembretes
  // tem o abandono ligado — sem isso, este bloco é o mesmo de sempre.
  if (termo || clausula) {
    if (doc.y > doc.page.height - 200) doc.addPage();

    sectionTitle(termo ? "Termo de garantia" : "Retirada");

    if (clausula) {
      doc
        .font("Helvetica-Bold")
        .fontSize(7.5)
        .fillColor("#1A1A1A")
        .text(clausula, left, doc.y, { width: pageWidth, align: "justify" });
      if (termo) doc.moveDown(0.3);
    }

    if (termo) {
      doc
        .font("Helvetica")
        .fontSize(7.5)
        .fillColor(GRAY)
        .text(termo, left, doc.y, { width: pageWidth, align: "justify" });
    }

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

  return fechar();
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

  // Opções da empresa. Uma leitura que falhe não pode impedir a O.S. de sair:
  // cai no PDF de sempre, sem a cláusula.
  const folhaUnica = await folhaUnicaLigada(Number(companyId)).catch(err => {
    logger.warn(`O.S.: não foi possível ler a opção de folha única (empresa ${companyId}): ${err}`);
    return false;
  });
  const abandonoDias = await diasDoAbandonoParaPdf(Number(companyId)).catch(err => {
    logger.warn(`O.S.: não foi possível ler o abandono da régua (empresa ${companyId}): ${err}`);
    return null;
  });

  return renderServiceOrderPdf(
    serviceOrder,
    company?.name || "",
    logoPath,
    termo,
    cor,
    apresentacao,
    { folhaUnica, abandonoDias }
  );
};

export default GenerateServiceOrderPdfService;
