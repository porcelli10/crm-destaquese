import axios from "axios";
import path from "path";

import AppError from "../../errors/AppError";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";

interface Request {
  messageId: string;
  companyId: number;
}

/**
 * Endereço do serviço de transcrição, dentro da rede do Swarm.
 *
 * Sem ele configurado o recurso fica DESLIGADO e diz isso na tela, em vez de
 * dar erro no clique — mesma régua da Agenda do Google e do Instagram quando
 * faltam as variáveis.
 */
const URL_DO_SERVICO = process.env.TRANSCRICAO_URL || "";

/**
 * Um áudio de 13 s é transcrito em ~2 s, mas o serviço processa UM POR VEZ: com
 * fila, o último de uma rajada espera os anteriores. 120 s cobre isso com folga
 * e ainda protege contra um pedido travado segurar a conexão para sempre.
 */
const TIMEOUT_MS = 120000;

export const transcricaoDisponivel = (): boolean => !!URL_DO_SERVICO;

/**
 * Transcreve o áudio de uma mensagem e guarda o texto nela.
 *
 * Só a pedido: não há transcrição automática. Decisão de 2026-08-21 — são 147
 * áudios recebidos por dia e a maioria nunca precisa ser lida.
 */
const TranscreverAudioService = async ({
  messageId,
  companyId
}: Request): Promise<Message> => {
  if (!URL_DO_SERVICO) {
    throw new AppError("ERR_TRANSCRICAO_INDISPONIVEL", 400);
  }

  // O `companyId` entra na BUSCA, não numa conferência depois: sem ele, um id
  // solto transcreveria — e devolveria — o áudio de outro cliente do CRM.
  const mensagem = await Message.findOne({
    where: { id: messageId, companyId },
    include: [{ model: Ticket, as: "ticket", attributes: ["id", "uuid"] }]
  });

  if (!mensagem) {
    throw new AppError("ERR_NO_MESSAGE_FOUND", 404);
  }

  if (mensagem.mediaType !== "audio") {
    throw new AppError("ERR_TRANSCRICAO_SO_AUDIO", 400);
  }

  // Já transcrita: devolve o que está guardado. Transcrever de novo custaria
  // CPU para produzir o mesmo texto.
  if (mensagem.transcription && mensagem.transcriptionStatus === "pronta") {
    return mensagem;
  }

  if (!mensagem.mediaUrl) {
    await mensagem.update({ transcriptionStatus: "sem_arquivo" });
    return mensagem;
  }

  // O model devolve `mediaUrl` como URL completa (o getter monta o BACKEND_URL
  // na frente); o serviço quer o nome do arquivo, que é o que está na coluna.
  const arquivo = path.basename(mensagem.getDataValue("mediaUrl") || "");

  try {
    const { data } = await axios.post(
      `${URL_DO_SERVICO}/transcrever`,
      { arquivo },
      { timeout: TIMEOUT_MS }
    );

    const texto = (data?.texto || "").trim();

    await mensagem.update({
      transcription: texto || null,
      // Áudio sem fala reconhecida não é falha, e a diferença importa: falha
      // convida a tentar de novo, silêncio não.
      transcriptionStatus: texto ? "pronta" : "vazia"
    });
  } catch (err: any) {
    const semArquivo = err?.response?.status === 404;

    await mensagem.update({
      transcriptionStatus: semArquivo ? "sem_arquivo" : "falhou"
    });

    logger.warn(
      `[transcricao] falhou na mensagem ${messageId} (empresa ${companyId}): ${
        semArquivo ? "arquivo nao esta mais no servidor" : err?.message
      }`
    );
  }

  await mensagem.reload();

  /*
   * Avisa quem está com a conversa aberta. Dois atendentes podem estar olhando
   * o mesmo atendimento, e sem isto só quem clicou veria o texto — o outro
   * clicaria de novo, gastando CPU para produzir o que já existe.
   */
  try {
    const io = getIO();
    io.to(`${mensagem.ticketId}`).emit(`company-${companyId}-appMessage`, {
      action: "update",
      message: mensagem
    });
  } catch (err: any) {
    logger.debug(`[transcricao] sem socket para avisar: ${err?.message}`);
  }

  return mensagem;
};

export default TranscreverAudioService;
