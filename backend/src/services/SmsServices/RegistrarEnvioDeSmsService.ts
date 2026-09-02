import SmsMessage from "../../models/SmsMessage";
import { StatusDeSms } from "../../helpers/statusDeSms";
import { logger } from "../../utils/logger";

/**
 * Grava a linha do SMS que chegou ao provedor.
 *
 * ## Por que existe
 *
 * No BYOA o CRM não debita nada, então não há linha em `SmsTransactions`: até
 * 2026-09-02 um SMS enviado pela conta do cliente deixava rastro **só no log
 * do container**, que some. É essa linha que o webhook de status do Dizparos
 * vai encontrar depois — sem ela, o evento chega e não tem onde pousar.
 *
 * ## NUNCA lança, e a razão não é elegância
 *
 * Quem chama é o `SendSmsService`, DEPOIS de a mensagem já ter saído. Um erro
 * aqui não pode virar "falha no envio": a mensagem foi entregue ao provedor e
 * possivelmente cobrada, e devolver falha faria a campanha estornar saldo e
 * o atendente reenviar — mandando duas.
 *
 * O preço de falhar é perder o status daquela mensagem, e ele fica no log.
 */
const RegistrarEnvioDeSmsService = async ({
  companyId,
  provider,
  numero,
  texto,
  segmentos,
  reference,
  status = "aceito",
  statusDetail,
  campaignId,
  origem
}: {
  companyId: number;
  provider: string;
  numero: string;
  texto: string;
  segmentos: number;
  /** O id da mensagem no provedor. Vazio = não há como conciliar depois. */
  reference?: string | null;
  status?: StatusDeSms;
  statusDetail?: string | null;
  campaignId?: number | null;
  origem?: string | null;
}): Promise<SmsMessage | null> => {
  try {
    return await SmsMessage.create({
      companyId,
      provider,
      // String vazia vira NULO: o índice único é parcial e ignora nulos, mas
      // trataria dois `""` como repetidos — e a Comtele nova devolve
      // exatamente isso em todo envio.
      reference: (reference || "").trim() || null,
      number: numero,
      body: texto,
      segments: segmentos,
      status,
      statusDetail: statusDetail || null,
      /*
       * `statusAt` fica NULO no envio, e isso é uma afirmação: nenhum evento
       * do provedor chegou ainda. Carimbar a hora daqui faria a tela dizer
       * "status atualizado agora" sobre um status que é só o nosso palpite.
       */
      campaignId: campaignId ?? null,
      origin: origem || null
    } as any);
  } catch (err: any) {
    logger.warn(
      `[sms] não consegui registrar o envio para ${numero} (empresa ${companyId}): ${err?.message ||
        err}`
    );
    return null;
  }
};

export default RegistrarEnvioDeSmsService;
