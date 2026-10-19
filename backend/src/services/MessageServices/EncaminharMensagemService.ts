import fs from "fs";
import path from "path";
import crypto from "crypto";
import { lookup } from "mime-types";
import AppError from "../../errors/AppError";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import ShowTicketService from "../TicketServices/ShowTicketService";
import SendWhatsAppMessage from "../WbotServices/SendWhatsAppMessage";
import SendWhatsAppMedia from "../WbotServices/SendWhatsAppMedia";
import AutorDaRespostaNoPainelService from "../TicketServices/AutorDaRespostaNoPainelService";
import AssumirTicketAoResponderService from "../TicketServices/AssumirTicketAoResponderService";
import { prepararMidiaParaEnvio } from "../../helpers/prepararMidiaParaEnvio";
import {
  limparMidiaDoEnvioFalho,
  PASTA_PUBLICA
} from "../../helpers/apagarUploadNaoEnviado";
import {
  MAX_DESTINOS,
  destinosValidos,
  planoDeEncaminhamento
} from "../../helpers/encaminharMensagem";
import { logger } from "../../utils/logger";

interface Pedido {
  messageId: string;
  contactIds: unknown;
  companyId: number;
  userId: number;
}

export interface ResultadoDoDestino {
  contactId: number;
  nome: string;
  ok: boolean;
  ticketUuid?: string;
  motivo?: string;
}

/**
 * O atendimento para onde a mensagem vai: o mais recente daquele contato na
 * empresa, em qualquer situação. Encaminhar não ABRE atendimento — o contato
 * que nunca conversou não tem conexão por onde a mensagem sair.
 */
const atendimentoDoContato = async (
  contactId: number,
  companyId: number
): Promise<Ticket | null> =>
  Ticket.findOne({
    where: { contactId, companyId, isGroup: false },
    order: [["updatedAt", "DESC"]]
  });

/**
 * Copia o arquivo da mensagem para um nome novo antes de enviar. Os senders
 * podem CONVERTER e APAGAR o arquivo que recebem (o áudio do gravador vira
 * .ogg e o original some) — mandar o arquivo da mensagem de origem estragaria
 * a conversa de onde ela veio. A cópia passa pela deduplicação por hash, então
 * foto e vídeo voltam a ser um arquivo só no disco.
 */
const copiaDoArquivo = (arquivo: string, nomeOriginal: string) => {
  const origem = path.join(PASTA_PUBLICA, arquivo);
  if (!fs.existsSync(origem)) return null;

  const extensao = path.extname(arquivo).toLowerCase();
  const nome = `encaminhada-${Date.now()}-${crypto
    .randomBytes(4)
    .toString("hex")}${extensao}`;
  const destino = path.join(PASTA_PUBLICA, nome);
  fs.copyFileSync(origem, destino);

  return {
    fieldname: "medias",
    originalname: nomeOriginal,
    encoding: "7bit",
    mimetype: String(lookup(extensao) || "application/octet-stream"),
    destination: PASTA_PUBLICA,
    filename: nome,
    path: destino,
    size: fs.statSync(destino).size
  } as unknown as Express.Multer.File;
};

const EncaminharMensagemService = async ({
  messageId,
  contactIds,
  companyId,
  userId
}: Pedido): Promise<ResultadoDoDestino[]> => {
  const destinos = destinosValidos(contactIds);
  if (destinos.length === 0) {
    throw new AppError("Escolha ao menos um contato.", 400);
  }
  if (destinos.length > MAX_DESTINOS) {
    throw new AppError(`Dá para encaminhar para no máximo ${MAX_DESTINOS} contatos por vez.`, 400);
  }

  // A empresa entra no WHERE: id de mensagem de outro cliente do CRM não volta.
  const mensagem = await Message.findOne({
    where: { id: messageId, companyId }
  });
  if (!mensagem) {
    throw new AppError("Mensagem não encontrada.", 404);
  }

  const plano = planoDeEncaminhamento({
    body: mensagem.body,
    mediaType: mensagem.mediaType,
    mediaUrl: mensagem.getDataValue("mediaUrl") as string | null,
    isDeleted: mensagem.isDeleted
  });
  if (plano.tipo === "recusada") {
    throw new AppError(plano.motivo, 400);
  }
  if (
    plano.tipo === "midia" &&
    !fs.existsSync(path.join(PASTA_PUBLICA, plano.arquivo))
  ) {
    throw new AppError("O arquivo desta mensagem não está mais no servidor.", 404);
  }

  const contatos = await Contact.findAll({
    where: { id: destinos, companyId },
    attributes: ["id", "name"]
  });
  const nomePorId = new Map(contatos.map(c => [c.id, c.name]));

  const resultados: ResultadoDoDestino[] = [];

  /*
   * Em SÉRIE: cada destino é uma mensagem para um cliente, e o resultado de
   * cada um é relatado à parte — um que falha (janela de 24h fechada é o caso
   * comum) não impede os outros.
   */
  for (const contactId of destinos) {
    const nome = nomePorId.get(contactId);
    if (nome === undefined) {
      resultados.push({ contactId, nome: "", ok: false, motivo: "Contato não encontrado." });
      continue;
    }

    try {
      const achado = await atendimentoDoContato(contactId, companyId);
      if (!achado) {
        throw new AppError("Este contato ainda não tem conversa; abra uma pelo botão Novo.", 400);
      }
      if (!achado.whatsappId) {
        throw new AppError("A conversa deste contato está sem conexão.", 400);
      }

      const ticket = await ShowTicketService(achado.id, companyId);
      const autor = await AutorDaRespostaNoPainelService(ticket, userId, companyId);

      if (plano.tipo === "texto") {
        await SendWhatsAppMessage({ body: plano.corpo, ticket, autor });
      } else {
        const media = copiaDoArquivo(plano.arquivo, plano.nomeOriginal);
        if (!media) {
          throw new AppError("O arquivo desta mensagem não está mais no servidor.", 404);
        }
        await prepararMidiaParaEnvio(media);
        try {
          await SendWhatsAppMedia({
            media,
            ticket,
            body: plano.legenda,
            autor,
            comoNotaDeVoz: plano.notaDeVoz || undefined
          });
        } catch (err: any) {
          await limparMidiaDoEnvioFalho(media, err?.message || String(err));
          throw err;
        }
      }

      // Encaminhar é responder: mesma regra do envio pelo painel.
      await AssumirTicketAoResponderService(ticket, userId, companyId);

      resultados.push({ contactId, nome, ok: true, ticketUuid: ticket.uuid });
    } catch (err: any) {
      const motivo =
        err instanceof AppError || err?.statusCode
          ? err.message
          : "Não foi possível enviar.";
      logger.warn(
        `[encaminhar] mensagem ${messageId} para o contato ${contactId}: ${err?.message || err}`
      );
      resultados.push({ contactId, nome, ok: false, motivo });
    }
  }

  return resultados;
};

export default EncaminharMensagemService;
