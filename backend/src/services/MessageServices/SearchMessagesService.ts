import { Op, Sequelize } from "sequelize";
import Message from "../../models/Message";
import ShowTicketService from "../TicketServices/ShowTicketService";
import { colunaSemAcento } from "../../helpers/buscaSemAcento";
import {
  LIMITE_DE_RESULTADOS,
  padraoDeBusca,
  palavrasDoTermo,
  termoDeBusca,
  textoDoAcerto,
  trechoDoResultado
} from "../../helpers/buscaNaConversa";

interface Request {
  ticketId: string;
  companyId: number;
  /** O que a pessoa digitou na lupa do chat. */
  q: unknown;
  /** As filas do atendente, quando ele não é admin — a mesma régua de ler a conversa. */
  queues?: number[];
}

export interface ResultadoDaBusca {
  id: string;
  createdAt: Date;
  fromMe: boolean;
  mediaType: string | null;
  /** Texto em volta do acerto, para a lista. */
  trecho: string;
}

export interface RespostaDaBusca {
  termo: string | null;
  resultados: ResultadoDaBusca[];
  /** Havia mais acertos do que o limite devolvido. */
  truncado: boolean;
}

/**
 * Busca de texto dentro de UMA conversa — a lupa do chat, como a do WhatsApp.
 *
 * Procura no corpo da mensagem e na transcrição do áudio, ignorando acento e
 * maiúscula. A transcrição entra porque quem procura um assunto não sabe se
 * ele foi dito por escrito ou em áudio; sem ela, a busca "não achava" o que
 * está dentro do áudio já transcrito.
 *
 * É só leitura e não marca nada como lido. O ticket é conferido contra a
 * empresa antes de qualquer consulta, e o `companyId` também entra na busca.
 *
 * Termo curto demais devolve lista vazia (não erro): a tela chama enquanto a
 * pessoa digita, e uma letra só casaria com a conversa inteira.
 */
const SearchMessagesService = async ({
  ticketId,
  companyId,
  q,
  queues = []
}: Request): Promise<RespostaDaBusca> => {
  // Lança 404 se o atendimento não for desta empresa.
  await ShowTicketService(ticketId, companyId);

  const termo = termoDeBusca(q);
  if (!termo) return { termo: null, resultados: [], truncado: false };

  // Por palavras, como o WhatsApp: todas na mensagem, em qualquer ordem.
  const palavras = palavrasDoTermo(termo);

  const where: any = {
    ticketId,
    companyId,
    [Op.and]: palavras.map(palavra => {
      const padrao = padraoDeBusca(palavra);
      return {
        [Op.or]: [
          Sequelize.where(colunaSemAcento("Message.body"), {
            [Op.like]: padrao
          }),
          Sequelize.where(colunaSemAcento("Message.transcription"), {
            [Op.like]: padrao
          })
        ]
      };
    })
  };

  if (queues.length > 0) {
    where.queueId = { [Op.or]: { [Op.in]: queues, [Op.eq]: null } };
  }

  // Um a mais que o limite, só para saber se houve corte.
  const linhas = await Message.findAll({
    where,
    attributes: [
      "id",
      "createdAt",
      "fromMe",
      "mediaType",
      "body",
      "transcription"
    ],
    order: [["createdAt", "DESC"]],
    limit: LIMITE_DE_RESULTADOS + 1
  });

  const truncado = linhas.length > LIMITE_DE_RESULTADOS;

  const resultados = linhas.slice(0, LIMITE_DE_RESULTADOS).map(m => ({
    id: m.id,
    createdAt: m.createdAt,
    fromMe: !!m.fromMe,
    mediaType: m.mediaType || null,
    trecho: trechoDoResultado(
      textoDoAcerto(m.body, (m as any).transcription, palavras[0]),
      palavras[0]
    )
  }));

  return { termo, resultados, truncado };
};

export default SearchMessagesService;
