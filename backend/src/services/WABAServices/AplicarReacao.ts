import { getIO } from "../../libs/socket";
import Message from "../../models/Message";
import MessageReaction from "../../models/MessageReaction";
import { logger } from "../../utils/logger";

/*
 * O cliente — ou a loja, pelo celular — reagiu a uma mensagem.
 *
 * ## A reação virava um BALÃO SOLTO no meio da conversa
 *
 * Até 2026-08-27 o payload de reação caía no parser comum e virava uma
 * mensagem nova com o corpo "Reagiu com 👍", desconectada da mensagem a que se
 * referia. O atendente via um balão sozinho e tinha de adivinhar a qual frase
 * o polegar pertencia — e quando a conversa era longa, não dava para adivinhar.
 *
 * Medido em produção em 2026-08-27: **504 dessas linhas em 17 empresas** desde
 * 20/08, e **71 cards da lista de atendimentos** exibindo "Reagiu com 👍" como
 * prévia da conversa, porque uma reação virava `Tickets.lastMessage` como
 * qualquer mensagem.
 *
 * ## Os dois caminhos mandam o MESMO payload
 *
 * Reação do CLIENTE chega em `messages[]`; reação da LOJA feita no celular
 * chega em `message_echoes[]`, com o mesmo formato:
 *
 *     {"type":"reaction","reaction":{"message_id":"wamid…","emoji":"👍"}}
 *
 * Por isso é UMA implementação com dois chamadores, exatamente como o
 * `AplicarEdicaoOuRemocao` ao lado. Duas divergiriam no silêncio: um lado
 * colaria a reação na mensagem e o outro continuaria criando o balão, conforme
 * quem reagiu.
 *
 * ## Emoji VAZIO quer dizer que a reação foi TIRADA
 *
 * A Meta manda o mesmo tipo para pôr e para tirar. Sem tratar, tirar a reação
 * gravaria um emoji vazio e a tela mostraria uma bolha em branco colada na
 * mensagem — pior do que não mostrar nada.
 *
 * ## Vem ANTES de contato e ticket
 *
 * Mesma razão do `revoke`: o `FindOrCreateTicketService` **reabre atendimento
 * fechado em `pending`**. Sem isso, um polegar numa conversa de três meses
 * atrás ressuscitaria o atendimento e o jogaria na fila de quem está
 * trabalhando.
 */

export const ehReacao = (tipo: any): boolean => String(tipo) === "reaction";

interface Request {
  /** O objeto da mensagem como a Meta manda (eco ou recebida). */
  msg: any;
  companyId: number;
  /** Só para o log dizer de onde veio quando algo não casar. */
  origem: "recebida" | "eco";
}

/**
 * Cola a reação na mensagem original.
 *
 * Devolve `true` quando o payload ERA uma reação — e aí quem chamou não deve
 * gravar mensagem nova, **tenha a original sido encontrada ou não**. Achar que
 * "não encontrei, então grava" é exatamente o que produzia o balão solto.
 */
const AplicarReacao = async ({
  msg,
  companyId,
  origem
}: Request): Promise<boolean> => {
  if (!ehReacao(msg?.type)) return false;

  const payload = msg.reaction || {};
  const originalId = payload.message_id;
  const emoji = String(payload.emoji || "").trim();

  const original = originalId ? await Message.findByPk(originalId) : null;

  if (!original) {
    /*
     * Caso NORMAL, não defeito: a mensagem reagida pode ser anterior à
     * conexão, ou ter se perdido numa falha de download. Sem ela não há onde
     * colar a reação — e gravar uma mensagem nova no lugar seria justamente o
     * balão que este serviço existe para remover.
     */
    logger.warn(
      `[oficial] reação (${origem}) para mensagem desconhecida (${originalId}) — ignorada`
    );
    return true;
  }

  /*
   * O eco é o que a LOJA fez; `messages[]` é o que o cliente fez. É esta
   * bandeira que decide de que lado a bolha aparece na tela, e é ela que
   * compõe a chave única — sem ela, a reação do cliente sobrescreveria a
   * nossa na mesma mensagem.
   */
  const fromMe = origem === "eco";

  if (!emoji) {
    // Tirou a reação: a linha SAI. Guardar um emoji vazio deixaria uma bolha
    // em branco colada na mensagem.
    await MessageReaction.destroy({
      where: { messageId: original.id, fromMe }
    });
  } else {
    /*
     * Reagir de novo TROCA o emoji, não empilha — é o comportamento do
     * WhatsApp, e é o que o índice único `(messageId, fromMe)` garante.
     *
     * Procurar-e-decidir em vez de `upsert` porque o `upsert` do Sequelize
     * precisa da chave PRIMÁRIA para reconhecer o conflito, e aqui a chave que
     * importa é a composta.
     */
    const atual = await MessageReaction.findOne({
      where: { messageId: original.id, fromMe }
    });

    if (atual) {
      await atual.update({ emoji });
    } else {
      await MessageReaction.create({
        messageId: original.id,
        companyId,
        emoji,
        fromMe
      } as any);
    }
  }

  /*
   * A tela recebe a MENSAGEM com as reações dela — `action: "update"`, nunca
   * `create`. A mensagem não é nova; `create` duplicaria o balão para quem
   * estivesse com a conversa aberta.
   *
   * As reações são relidas do banco em vez de montadas à mão a partir do que
   * acabou de acontecer: assim o payload mostra o estado FINAL, com a reação
   * do outro lado junto, e a tela não precisa reconciliar nada.
   */
  try {
    const reactions = await MessageReaction.findAll({
      where: { messageId: original.id },
      attributes: ["id", "emoji", "fromMe"]
    });

    (original as any).setDataValue("reactions", reactions);

    getIO()
      .to(original.ticketId.toString())
      .emit(`company-${companyId}-appMessage`, {
        action: "update",
        message: original
      });
  } catch (err) {
    /*
     * `getIO()` não existe em script de linha de comando, e um erro ao AVISAR
     * não pode desfazer a reação já gravada — mesma regra do registrador da
     * linha do tempo e do `AplicarEdicaoOuRemocao`.
     */
    logger.warn(
      `[oficial] reação gravada, mas sem socket: ${(err as any)?.message || err}`
    );
  }

  logger.info(
    `[oficial] reação ${emoji || "(removida)"} (${origem}) aplicada na mensagem ${originalId}`
  );

  return true;
};

export default AplicarReacao;
