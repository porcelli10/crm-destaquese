import { getIO } from "../../libs/socket";
import Message from "../../models/Message";
import { logger } from "../../utils/logger";
import parseIncomingMessage from "../../helpers/conteudoDaMensagemOficial";

/*
 * O cliente editou ou apagou uma mensagem.
 *
 * ## Os dois caminhos mandam o MESMO payload, e só um era tratado
 *
 * `HandleOfficialWebhook` já sabia fazer isso desde a Coexistência — mas só no
 * **eco** (`message_echoes`), que é quando a LOJA apaga ou edita pelo celular.
 * Quando é o CLIENTE, a mesma coisa chega em `messages[]` e caía no `default`
 * de `parseIncomingMessage`, virando um balão de lixo:
 *
 *     Mensagem de tipo "edit" ainda não exibida pelo CRM
 *
 * Medido em produção em 2026-08-24: **61 `edit` em 14 empresas e 56 `revoke`
 * em 13** desde 20/08. E o payload dos dois lados é idêntico — conferido no
 * log de produção, não deduzido:
 *
 *     {"type":"edit",   "edit":{"original_message_id":"wamid…",
 *                               "message":{"type":"text","text":{"body":"ok"}}}}
 *     {"type":"revoke", "revoke":{"original_message_id":"wamid…"}}
 *
 * Por isso é UMA implementação com dois chamadores. Duas divergiriam justamente
 * no silêncio: um lado marcaria a mensagem como apagada e o outro não, e o
 * atendente veria a conversa contar duas histórias diferentes conforme quem
 * apagou.
 *
 * ## O estrago era maior que o balão de lixo
 *
 * - No `edit`, a mensagem ORIGINAL ficava com o texto errado. As correções
 *   medidas em produção são exatamente as que mais importam: "ok",
 *   "TV TCL", "12 anos", "Ai desculpa eu não vi".
 * - No `revoke`, a mensagem apagada **continuava aparecendo**, como se o
 *   cliente não tivesse apagado nada.
 * - E no caminho do cliente isso rodava DEPOIS do
 *   `FindOrCreateTicketService`, que **reabre atendimento fechado em
 *   `pending`**: apagar uma mensagem de uma conversa antiga ressuscitava o
 *   atendimento e ainda deixava lixo dentro dele. É por isso que a chamada
 *   entra antes de tocar em contato e ticket.
 */

/** Os dois tipos que referenciam uma mensagem já gravada. */
export const TIPOS_DE_ALTERACAO = ["edit", "revoke"] as const;

export const ehEdicaoOuRemocao = (tipo: any): boolean =>
  TIPOS_DE_ALTERACAO.includes(String(tipo) as any);

interface Request {
  /** O objeto da mensagem como a Meta manda (eco ou recebida). */
  msg: any;
  companyId: number;
  /** Só para o log dizer de onde veio quando algo não casar. */
  origem: "recebida" | "eco";
}

/**
 * Aplica a edição ou a remoção na mensagem original.
 *
 * Devolve `true` quando o payload ERA uma alteração — e aí quem chamou não deve
 * gravar mensagem nova, tenha a original sido encontrada ou não. Achar que
 * "não encontrei, então grava" é o que produzia o balão de lixo.
 */
const AplicarEdicaoOuRemocao = async ({
  msg,
  companyId,
  origem
}: Request): Promise<boolean> => {
  const tipo = String(msg?.type || "");
  if (!ehEdicaoOuRemocao(tipo)) return false;

  const payload = msg[tipo] || {};
  const originalId = payload.original_message_id || msg.original_message_id;

  const original = originalId ? await Message.findByPk(originalId) : null;

  if (!original) {
    /*
     * Caso normal, não defeito: a mensagem editada pode ser anterior à
     * conexão, ou ter caído numa falha de download. Sem a original não há o
     * que atualizar — e gravar uma mensagem nova no lugar seria justamente o
     * lixo que este serviço existe para remover.
     */
    logger.warn(
      `[oficial] ${tipo} (${origem}) para mensagem desconhecida (${originalId}) — ignorado`
    );
    return true;
  }

  if (tipo === "revoke") {
    await original.update({ isDeleted: true });
  } else {
    // `payload.message` é a mensagem NOVA, no mesmo formato de uma recebida —
    // então quem sabe extrair o texto dela é o mesmo parser de sempre. O
    // fallback existe porque a Meta já mandou o corpo direto em `payload` em
    // algumas versões, e recusar ali deixaria a original com o texto velho.
    const { body: novoCorpo } = parseIncomingMessage(
      payload.message || payload
    );
    await original.update({ body: novoCorpo, isEdited: true });
  }

  /*
   * O socket é `action: "update"` na sala do TICKET, o mesmo que o eco já
   * usava: quem está com a conversa aberta vê o balão mudar sem F5. Não é
   * `create` — a mensagem não é nova, e criar duplicaria o balão na tela de
   * quem estivesse olhando.
   *
   * `getIO()` não existe em script de linha de comando, e um erro ao AVISAR
   * não pode desfazer a alteração que já foi gravada — mesma regra do
   * registrador da linha do tempo.
   */
  try {
    getIO()
      .to(original.ticketId.toString())
      .emit(`company-${companyId}-appMessage`, {
        action: "update",
        message: original
      });
  } catch (err) {
    logger.warn(`[oficial] ${tipo} gravado, mas sem socket: ${err}`);
  }

  logger.info(
    `[oficial] ${tipo} (${origem}) aplicado na mensagem ${originalId}`
  );

  return true;
};

export default AplicarEdicaoOuRemocao;
