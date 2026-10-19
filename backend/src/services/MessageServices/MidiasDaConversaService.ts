import fs from "fs";
import path from "path";
import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import Message from "../../models/Message";
import ShowTicketService from "../TicketServices/ShowTicketService";
import { montarZip, ArquivoDoZip } from "../../helpers/arquivoZip";

/**
 * Junta num .zip as fotos e vídeos escolhidos de UMA conversa — o "baixar
 * todas" do WhatsApp Web, para quando o cliente manda várias de uma vez.
 *
 * Quem enxerga o atendimento pode baixar: a régua é a de ler a conversa
 * (`ShowTicketService` confere a empresa), a mesma do PDF da conversa.
 */

const pastaPublica = path.resolve(__dirname, "..", "..", "..", "public");

/** Teto de arquivos por pedido. */
export const MAX_ARQUIVOS = 100;
/** Teto de bytes: o zip é montado em memória, no processo que atende todo mundo. */
export const MAX_BYTES = 300 * 1024 * 1024;

const TIPOS = ["image", "video"];

interface Pedido {
  ticketId: string | number;
  companyId: number;
  ids: Array<string | number>;
}

interface Resultado {
  zip: Buffer;
  nomeDoArquivo: string;
  incluidos: number;
  faltando: number;
}

const doisDigitos = (n: number) => String(n).padStart(2, "0");

/** Nome de arquivo sem nada que o Windows recuse. */
export const nomeSeguro = (texto: string): string =>
  (texto || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .toLowerCase() || "contato";

const MidiasDaConversaService = async ({
  ticketId,
  companyId,
  ids
}: Pedido): Promise<Resultado> => {
  const idsLimpos = Array.from(
    new Set((ids || []).map(id => String(id).trim()).filter(Boolean))
  );

  if (idsLimpos.length === 0) {
    throw new AppError("Escolha ao menos uma foto para baixar.", 400);
  }
  if (idsLimpos.length > MAX_ARQUIVOS) {
    throw new AppError(`São no máximo ${MAX_ARQUIVOS} arquivos por vez.`, 400);
  }

  const ticket = await ShowTicketService(ticketId, companyId);

  // O ticket e a empresa entram no WHERE: um id de mensagem de outra conversa
  // (ou de outro cliente do CRM) simplesmente não volta.
  const mensagens = await Message.findAll({
    where: {
      id: { [Op.in]: idsLimpos },
      ticketId: ticket.id,
      companyId,
      mediaType: { [Op.in]: TIPOS },
      isDeleted: false
    },
    order: [["createdAt", "ASC"]]
  });

  if (mensagens.length === 0) {
    throw new AppError("Nenhuma das fotos escolhidas está disponível.", 404);
  }

  const arquivos: ArquivoDoZip[] = [];
  let total = 0;
  let faltando = 0;

  mensagens.forEach(mensagem => {
    const bruto = mensagem.getDataValue("mediaUrl") as string | null;
    if (!bruto) {
      faltando += 1;
      return;
    }
    // `basename`: um valor estranho no banco não escapa da pasta de mídia.
    const caminho = path.join(pastaPublica, path.basename(bruto));
    if (!fs.existsSync(caminho)) {
      faltando += 1;
      return;
    }
    const conteudo = fs.readFileSync(caminho);
    total += conteudo.length;
    if (total > MAX_BYTES) {
      throw new AppError(
        "As fotos escolhidas passam de 300 MB. Baixe em partes menores.",
        400
      );
    }
    const extensao = path.extname(caminho).toLowerCase() || ".jpg";
    const prefixo = mensagem.mediaType === "video" ? "video" : "foto";
    arquivos.push({
      nome: `${prefixo}-${doisDigitos(arquivos.length + 1)}${extensao}`,
      conteudo,
      data: mensagem.createdAt
    });
  });

  if (arquivos.length === 0) {
    throw new AppError(
      "Os arquivos dessas fotos não estão mais no servidor.",
      404
    );
  }

  const primeira = mensagens[0].createdAt;
  const dia = `${primeira.getFullYear()}-${doisDigitos(
    primeira.getMonth() + 1
  )}-${doisDigitos(primeira.getDate())}`;
  const contato = nomeSeguro((ticket as any).contact?.name || "");

  return {
    zip: montarZip(arquivos),
    nomeDoArquivo: `fotos-${contato}-${dia}.zip`,
    incluidos: arquivos.length,
    faltando
  };
};

export default MidiasDaConversaService;
