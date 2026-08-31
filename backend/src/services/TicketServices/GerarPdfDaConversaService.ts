import fs from "fs";
import path from "path";
import { Op } from "sequelize";
import PDFDocument from "pdfkit";
import { format } from "date-fns";

import Message from "../../models/Message";
import User from "../../models/User";
import Company from "../../models/Company";
import ShowTicketService from "./ShowTicketService";
import textoParaPdf from "../../helpers/textoParaPdf";
import { resumoDeContatoNoCorpo } from "../../helpers/previaDeContatoCompartilhado";
import { logger } from "../../utils/logger";

/**
 * Exporta a conversa de um atendimento em PDF.
 *
 * ## PDFKit, nunca puppeteer
 *
 * A imagem do backend é `node:20-alpine` e **não tem Chromium**; o `puppeteer`
 * está no `package.json` e não funciona lá. Mesma decisão já tomada no PDF da
 * O.S., pelo mesmo motivo, e já anotada no CLAUDE.md.
 *
 * ## O arquivo NÃO é gravado em `public/`
 *
 * Diferente do PDF da O.S., que vai ao cliente por WhatsApp e por isso precisa
 * de arquivo com URL, aqui o destino é o download de quem clicou: o documento é
 * transmitido direto na resposta. Nada fica em disco, então não sobra arquivo
 * órfão engordando a pasta de mídia — que é justamente a pasta do bind mount
 * que entra no backup.
 *
 * ## O que vira imagem e o que vira linha de texto
 *
 * O PDFKit embute **só JPEG e PNG**. Medido no disco em 2026-08-19: 9.843
 * `.jpeg` + 945 `.jpg` + 186 `.png` são embutíveis; os 767 `.webp` (as
 * figurinhas do WhatsApp) não, e sem `sharp` na imagem não há como converter.
 * Áudio, vídeo e documento não têm o que desenhar.
 *
 * Nada disso vira silêncio: cada um sai como uma linha dizendo o que era, e
 * arquivo que sumiu do servidor diz que sumiu. Balão vazio no meio da conversa
 * lê como defeito do PDF, não como "aqui tinha um áudio" — mesmo raciocínio do
 * `media_placeholder` da importação de histórico.
 *
 * ## Sem corte silencioso
 *
 * Não há teto de mensagens nem de imagens. Medido na produção: o maior
 * atendimento tem **4.633 mensagens**, o recordista de imagens tem **124** e a
 * imagem média pesa 123 KB — o pior caso realista dá uns 15 MB, um download
 * comum. Teto arbitrário produziria um PDF que parece completo e não está, que
 * é pior do que um arquivo grande. O que existe é o filtro de **período**,
 * escolhido por quem exporta.
 *
 * ## O cursor do PDFKit NÃO anda sozinho depois de uma imagem
 *
 * Medido nesta versão da lib: `doc.image(...)` deixa `doc.y` onde estava, com
 * ou sem `x`/`y` explícitos — o `if (this.y === y)` que deveria avançar compara
 * contra um `y` que o próprio método já alterou. Por isso a altura é calculada
 * na mão a partir de `openImage()` e somada em `doc.y`. Sem isso a mensagem
 * seguinte é escrita POR CIMA da foto. (`doc.text` avança normal — só a imagem
 * não.)
 */

const MARGEM = 40;
const LADO_MAXIMO_DA_IMAGEM = 260;

const ROXO = "#682EE3";
const TINTA = "#1A1A1A";
const CINZA = "#6B6B6B";
const VERMELHO = "#B3261E";
const FIO = "#E5E2DA";

const pastaPublica = path.resolve(__dirname, "..", "..", "..", "public");

// O PDFKit desenha JPEG e PNG e mais nada.
const EMBUTIVEIS = [".jpg", ".jpeg", ".png"];

const ROTULO_DA_MIDIA: Record<string, string> = {
  audio: "áudio",
  video: "vídeo",
  document: "documento",
  application: "arquivo",
  image: "imagem",
  media_placeholder: "mídia não sincronizada do histórico"
};

interface Request {
  ticketId: string | number;
  companyId: number;
  desde?: string;
  ate?: string;
  comImagens?: boolean;
}

export interface ConversaParaPdf {
  nomeDoArquivo: string;
  totalDeMensagens: number;
  desenhar: (destino: NodeJS.WritableStream) => Promise<void>;
}

const dataValida = (valor?: string): Date | null => {
  if (!valor) return null;
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d;
};

const formatarData = (valor: any): string => {
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return "-";
  return format(d, "dd/MM/yyyy HH:mm");
};

/**
 * Quem escreveu a mensagem, no mesmo vocabulário do selo de autoria da tela
 * (`components/MessageAuthorBadge`). Duas escalas para a mesma coluna
 * divergiriam, e o PDF diria uma coisa e a conversa outra.
 *
 * `origin` nulo é anterior a 2026-08-07 e **não é chutado**: diz só que saiu
 * pelo atendimento, que é tudo que se sabe.
 */
export const autorDaMensagem = (
  mensagem: any,
  nomeDoContato: string
): { nome: string; nossa: boolean } => {
  if (!mensagem.fromMe) return { nome: nomeDoContato, nossa: false };

  switch (mensagem.origin) {
    case "user":
      return {
        nome: mensagem.user?.name
          ? `${mensagem.user.name} (pelo CRM)`
          : "Atendente (pelo CRM)",
        nossa: true
      };
    case "phone":
      return { nome: "Atendente (pelo celular)", nossa: true };
    case "ai":
      return { nome: "Agente de IA", nossa: true };
    case "system":
      return { nome: "Envio automático do sistema", nossa: true };
    default:
      return { nome: "Atendimento", nossa: true };
  }
};

const caminhoNoDisco = (mensagem: any): string | null => {
  const arquivo = mensagem.getDataValue
    ? mensagem.getDataValue("mediaUrl")
    : mensagem.mediaUrl;
  if (!arquivo) return null;
  // `mediaUrl` guarda só o NOME do arquivo; quem monta a URL é o getter do
  // model. O `basename` impede que um valor estranho no banco escape da pasta.
  return path.join(pastaPublica, path.basename(String(arquivo)));
};

interface DesenharParams {
  destino: NodeJS.WritableStream;
  ticket: any;
  mensagens: any[];
  empresaNome: string;
  nomeDoContato: string;
  numero: string;
  inicio: Date | null;
  fim: Date | null;
  comImagens: boolean;
}

export const desenharConversa = ({
  destino,
  ticket,
  mensagens,
  empresaNome,
  nomeDoContato,
  numero,
  inicio,
  fim,
  comImagens
}: DesenharParams): Promise<void> =>
  new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: MARGEM });
    const largura = doc.page.width - MARGEM * 2;
    const rodape = doc.page.height - MARGEM;

    doc.on("error", reject);
    destino.on("error", reject);
    doc.pipe(destino);
    doc.on("end", () => resolve());

    const escrever = (
      texto: string,
      opcoes: { fonte?: string; tamanho?: number; cor?: string; recuo?: number }
    ) => {
      const recuo = opcoes.recuo ?? 0;
      doc
        .font(opcoes.fonte || "Helvetica")
        .fontSize(opcoes.tamanho || 10)
        .fillColor(opcoes.cor || TINTA)
        .text(texto, MARGEM + recuo, doc.y, { width: largura - recuo });
    };

    // ---------------------------------------------------------- cabeçalho
    doc.rect(0, 0, doc.page.width, 4).fill(ROXO);
    doc
      .fillColor(TINTA)
      .font("Helvetica-Bold")
      .fontSize(16)
      .text(textoParaPdf(nomeDoContato), MARGEM, 40, { width: largura });

    const linhasDoCabecalho = [
      numero ? `Número: ${numero}` : null,
      `Atendimento nº ${ticket.id}`,
      ticket.whatsapp?.name
        ? `Conexão: ${textoParaPdf(ticket.whatsapp.name)}`
        : null,
      ticket.user?.name ? `Atendente: ${textoParaPdf(ticket.user.name)}` : null,
      empresaNome ? `Empresa: ${textoParaPdf(empresaNome)}` : null,
      inicio || fim
        ? `Período: ${inicio ? formatarData(inicio) : "início"} até ${
            fim ? formatarData(fim) : "agora"
          }`
        : "Período: conversa completa",
      `${mensagens.length} mensagem${mensagens.length === 1 ? "" : "s"}`,
      `Exportado em ${formatarData(new Date())}`
    ].filter(Boolean) as string[];

    escrever(linhasDoCabecalho.join("  ·  "), { tamanho: 9, cor: CINZA });

    doc.moveDown(0.6);
    doc
      .moveTo(MARGEM, doc.y)
      .lineTo(doc.page.width - MARGEM, doc.y)
      .strokeColor(FIO)
      .stroke();
    doc.moveDown(0.8);

    if (!mensagens.length) {
      escrever("Nenhuma mensagem no período escolhido.", {
        tamanho: 11,
        cor: CINZA
      });
      doc.end();
      return;
    }

    let diaDesenhado = "";

    for (const mensagem of mensagens) {
      const dia = format(new Date(mensagem.createdAt), "dd/MM/yyyy");
      if (dia !== diaDesenhado) {
        diaDesenhado = dia;
        doc.moveDown(0.4);
        doc
          .font("Helvetica-Bold")
          .fontSize(9)
          .fillColor(CINZA)
          .text(dia, MARGEM, doc.y, { width: largura, align: "center" });
        doc.moveDown(0.4);
      }

      const autor = autorDaMensagem(mensagem, nomeDoContato);
      const hora = format(new Date(mensagem.createdAt), "HH:mm");

      escrever(`${textoParaPdf(autor.nome)} · ${hora}`, {
        fonte: "Helvetica-Bold",
        tamanho: 9,
        cor: autor.nossa ? ROXO : TINTA
      });

      // Mensagem apagada continua aparecendo, dizendo que foi apagada: sumir
      // com ela deixaria um buraco que ninguém consegue explicar depois.
      if (mensagem.isDeleted) {
        escrever("Mensagem apagada", {
          fonte: "Helvetica-Oblique",
          cor: CINZA,
          recuo: 10
        });
        doc.moveDown(0.5);
        continue;
      }

      /*
       * Contato compartilhado vira frase antes de virar texto do PDF. Sem
       * isto, o documento que o atendente manda ao cliente traria o payload da
       * Cloud API cru — chaves, base64 do vCard e tudo. São 633 mensagens
       * assim na base (medido em 2026-08-28).
       *
       * A frase é a mesma que o Painel "Ao vivo" usa; a tela da conversa
       * desenha um card, que num PDF não teria como ser clicado.
       */
      const corpo = textoParaPdf(
        resumoDeContatoNoCorpo(mensagem.body) || mensagem.body
      );
      const ehMidia =
        mensagem.mediaType && mensagem.mediaType !== "conversation";

      if (ehMidia) {
        const caminho = caminhoNoDisco(mensagem);
        const extensao = caminho ? path.extname(caminho).toLowerCase() : "";
        const existe = caminho ? fs.existsSync(caminho) : false;
        const rotulo =
          ROTULO_DA_MIDIA[mensagem.mediaType] || mensagem.mediaType;

        const daParaDesenhar =
          comImagens &&
          mensagem.mediaType === "image" &&
          existe &&
          EMBUTIVEIS.includes(extensao);

        let desenhou = false;

        if (daParaDesenhar) {
          try {
            // `openImage` existe em runtime (conferido nesta versão) e não está
            // no @types/pdfkit — daí o cast. Ele é o que devolve as dimensões
            // reais, sem as quais não dá para avançar o cursor na mão.
            const imagem = (doc as any).openImage(caminho as string);
            const escala = Math.min(
              LADO_MAXIMO_DA_IMAGEM / imagem.width,
              LADO_MAXIMO_DA_IMAGEM / imagem.height,
              1
            );
            const w = imagem.width * escala;
            const h = imagem.height * escala;

            // A imagem não quebra página sozinha: sem esta conta ela seria
            // desenhada por cima do rodapé e sairia cortada.
            if (doc.y + h > rodape) doc.addPage();

            doc.image(imagem, MARGEM + 10, doc.y, { width: w, height: h });
            doc.y += h;
            doc.moveDown(0.3);
            desenhou = true;
          } catch (erro: any) {
            // JPEG progressivo, arquivo truncado: a conversa não pode deixar
            // de sair por causa de uma foto.
            logger.warn(
              `[pdfDaConversa] não consegui embutir ${caminho}: ${erro?.message}`
            );
          }
        }

        if (!desenhou) {
          let aviso = `[${rotulo}]`;
          if (!existe) {
            aviso = `[${rotulo} — o arquivo não está mais no servidor]`;
          } else if (mensagem.mediaType === "image" && !comImagens) {
            aviso = "[imagem — não incluída nesta exportação]";
          } else if (
            mensagem.mediaType === "image" &&
            !EMBUTIVEIS.includes(extensao)
          ) {
            aviso = `[imagem em ${extensao.replace(".", "") ||
              "outro formato"} — o PDF só desenha JPEG e PNG]`;
          } else if (mensagem.mediaType === "image") {
            aviso = "[imagem que não pôde ser desenhada]";
          }
          escrever(aviso, {
            fonte: "Helvetica-Oblique",
            cor: CINZA,
            recuo: 10
          });
        }
      }

      if (corpo) {
        escrever(corpo, { recuo: 10 });
      }

      if (mensagem.failureReason) {
        escrever(`Não entregue: ${textoParaPdf(mensagem.failureReason)}`, {
          fonte: "Helvetica-Oblique",
          tamanho: 9,
          cor: VERMELHO,
          recuo: 10
        });
      }

      doc.moveDown(0.5);
    }

    doc.end();
  });

const GerarPdfDaConversaService = async ({
  ticketId,
  companyId,
  desde,
  ate,
  comImagens = true
}: Request): Promise<ConversaParaPdf> => {
  // Confere empresa e existência ANTES de qualquer escrita: depois que o
  // documento começa a ser transmitido não há como devolver um erro decente.
  const ticket = await ShowTicketService(ticketId, companyId);

  const inicio = dataValida(desde);
  const fim = dataValida(ate);

  const where: any = { ticketId: ticket.id, companyId };
  if (inicio || fim) {
    where.createdAt = {};
    if (inicio) where.createdAt[Op.gte] = inicio;
    if (fim) where.createdAt[Op.lte] = fim;
  }

  const mensagens = await Message.findAll({
    where,
    include: [{ model: User, as: "user", attributes: ["id", "name"] }],
    order: [["createdAt", "ASC"]]
  });

  const empresa = await Company.findByPk(companyId, {
    attributes: ["id", "name"]
  });

  const nomeDoContato = ticket.contact?.name || "Contato";

  return {
    nomeDoArquivo: `conversa-${ticket.id}-${format(
      new Date(),
      "yyyyMMdd-HHmmss"
    )}.pdf`,
    totalDeMensagens: mensagens.length,
    desenhar: (destino: NodeJS.WritableStream) =>
      desenharConversa({
        destino,
        ticket,
        mensagens,
        empresaNome: empresa?.name || "",
        nomeDoContato,
        numero: ticket.contact?.number || "",
        inicio,
        fim,
        comImagens
      })
  };
};

export default GerarPdfDaConversaService;
