import SmsMessage from "../../models/SmsMessage";
import {
  deveAplicarStatusDeSms,
  ehHomologacao,
  ehResposta,
  rotuloDoTipo,
  statusDoTipo,
  StatusDeSms
} from "../../helpers/statusDeSms";
import { logger } from "../../utils/logger";

/**
 * O que o Dizparos manda de volta depois do envio.
 *
 * ## São QUATRO webhooks no mesmo endereço, e três deles falam de coisas
 * diferentes
 *
 * | tipo | o que é | o que fazemos |
 * |---|---|---|
 * | 2000–2004 | status de entrega | aplica na linha da mensagem |
 * | 1000–1006 | recusa de validação (lista negra, ANATEL, "não perturbe"…) | vira `rejeitado`, com o motivo |
 * | 3000 | o destinatário RESPONDEU | guarda a resposta na linha |
 * | 5000 | campanha recusada na homologação | só log — ver abaixo |
 *
 * ## O tipo 5000 não tem onde pousar, e isso não é falha nossa
 *
 * Ele não traz referência de mensagem nenhuma — só uma frase. E fala de
 * campanha cadastrada no painel DELES, não dos envios que o CRM faz por API.
 * Inventar um dono para ele seria pior do que registrá-lo no log.
 *
 * ## A mesma coisa tem DOIS nomes
 *
 * O webhook de status chama `data.reference`; o de resposta chama
 * `data.sms_msg_id`, descrito como "ID de referência da mensagem original".
 * É o mesmo valor, com o mesmo prefixo `sms_msg_`. Ler os dois campos num
 * lugar só é o que evita um `if` por tipo de evento espalhado.
 */

export type VereditoDoWebhook =
  | "aplicado"
  | "resposta"
  | "repetido"
  | "regressivo"
  | "mensagem_desconhecida"
  | "sem_referencia"
  | "homologacao"
  | "tipo_desconhecido";

export interface ResultadoDoWebhook {
  verdito: VereditoDoWebhook;
  /** O status que passou a valer, quando algo mudou. */
  status?: StatusDeSms;
  smsMessageId?: number;
}

/** O identificador da mensagem, com os dois nomes que o provedor usa. */
export const referenciaDoEvento = (data: any): string =>
  String(data?.reference || data?.sms_msg_id || "").trim();

const ReceberStatusDoDizparosService = async ({
  companyId,
  payload
}: {
  companyId: number;
  payload: any;
}): Promise<ResultadoDoWebhook> => {
  const tipo = payload?.type;
  const eventId = String(payload?.webhook_event_id || "").trim();
  const data = payload?.data || {};
  const referencia = referenciaDoEvento(data);

  if (ehHomologacao(tipo)) {
    /*
     * Alto no log, e de propósito: nada foi enviado, e a única pessoa capaz
     * de agir é a que cadastrou a campanha no painel do provedor.
     */
    logger.warn(
      `[sms:dizparos] empresa ${companyId} — campanha recusada na homologação: ${data?.message ||
        "(sem detalhe)"}`
    );
    return { verdito: "homologacao" };
  }

  if (!referencia) {
    logger.warn(
      `[sms:dizparos] empresa ${companyId} — evento ${tipo} sem referência de mensagem`
    );
    return { verdito: "sem_referencia" };
  }

  const mensagem = await SmsMessage.findOne({
    // O `companyId` entra na BUSCA, nunca numa conferência depois: sem ele,
    // um token vazado escreveria status na mensagem de outro cliente do CRM.
    where: { companyId, reference: referencia }
  });

  if (!mensagem) {
    /*
     * Caso NORMAL, não erro. A conta do cliente é dele: ele manda SMS pelo
     * painel do provedor e por outras ferramentas, e esses eventos chegam
     * aqui igual. Também cai aqui a janela de milissegundos entre o provedor
     * aceitar o envio e o CRM gravar a linha.
     */
    logger.info(
      `[sms:dizparos] empresa ${companyId} — status ${tipo} de uma mensagem que o CRM não enviou (ref ${referencia})`
    );
    return { verdito: "mensagem_desconhecida" };
  }

  if (ehResposta(tipo)) {
    /*
     * A resposta é GUARDADA e não vira mensagem de ticket.
     *
     * SMS não é um canal do CRM — receber de verdade exigiria número
     * dedicado, como já está escrito no motor de SMS. Criar ticket a partir
     * daqui inventaria uma conversa que ninguém pode continuar: responder
     * exigiria outro SMS, sem histórico e sem janela.
     *
     * A resposta NÃO mexe no status de entrega: quem respondeu obviamente
     * recebeu, mas afirmar `entregue` a partir disso escreveria uma
     * confirmação de operadora que a operadora não deu.
     */
    await mensagem.update({
      reply: String(data?.reply ?? "").slice(0, 2000),
      repliedAt: new Date()
    } as any);

    logger.info(
      `[sms:dizparos] empresa ${companyId} — ${mensagem.number} respondeu ao SMS ${referencia}`
    );

    return { verdito: "resposta", smsMessageId: mensagem.id };
  }

  const novo = statusDoTipo(tipo);

  if (!novo) {
    /*
     * Tipo que este CRM ainda não sabe ler. Não vira status inventado nem
     * erro: o provedor pode acrescentar códigos, e o log é o que faz alguém
     * descobrir isso antes de um cliente reclamar.
     */
    logger.warn(
      `[sms:dizparos] empresa ${companyId} — tipo ${tipo} desconhecido (${payload?.type_description ||
        "sem descrição"})`
    );
    return { verdito: "tipo_desconhecido" };
  }

  /*
   * Reenvio do MESMO evento. A documentação deles diz que webhook com falha é
   * reprocessado até 3 vezes, com 5 min de intervalo — então isto acontece.
   *
   * A régua de status já tornaria a reaplicação inofensiva; esta guarda a
   * torna também gratuita, e não é ela que garante a idempotência.
   */
  if (eventId && mensagem.lastEventId === eventId) {
    return { verdito: "repetido", status: mensagem.status };
  }

  if (!deveAplicarStatusDeSms(mensagem.status, novo)) {
    /*
     * Chegou fora de ordem, ou depois de uma falha. Ver
     * `helpers/statusDeSms`: falha vence progresso e é terminal — senão um
     * "enviado" atrasado apagaria o vermelho de uma mensagem recusada.
     */
    logger.info(
      `[sms:dizparos] empresa ${companyId} — status ${novo} descartado sobre ${mensagem.status} (ref ${referencia})`
    );
    return { verdito: "regressivo", status: mensagem.status };
  }

  await mensagem.update({
    status: novo,
    statusCode: Number(tipo),
    /*
     * O rótulo é o do próprio Dizparos, em português, e cai no
     * `type_description` cru quando o tipo é novo. Traduzir para palavras
     * nossas criaria um segundo vocabulário, e o painel deles diria outra —
     * a mesma decisão já tomada na aba Entregas da Comtele.
     */
    statusDetail: rotuloDoTipo(tipo, payload?.type_description),
    statusAt: new Date(),
    lastEventId: eventId || null
  } as any);

  logger.info(
    `[sms:dizparos] empresa ${companyId} — ${mensagem.number} agora é ${novo} (tipo ${tipo}, ref ${referencia})`
  );

  return { verdito: "aplicado", status: novo, smsMessageId: mensagem.id };
};

export default ReceberStatusDoDizparosService;
