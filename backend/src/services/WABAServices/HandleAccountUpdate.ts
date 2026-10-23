import { Op } from "sequelize";
import Whatsapp from "../../models/Whatsapp";
import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";
import { conexaoCaiu, conexaoVoltou } from "../WhatsappService/AvisarQuedaDeConexaoService";

/**
 * Webhook `account_update` da WABA.
 *
 * ## Por que ele existe, e por que a falta dele era invisível
 *
 * Cliente em Coexistência que **troca de celular ou reinstala o WhatsApp
 * Business é desconectado pela Meta**: o companion da Cloud API é offboarded
 * sozinho, e a partir daí a conexão não envia nem recebe mais nada. No CRM ela
 * continua `CONNECTED`, porque nada nos avisava — o app não estava inscrito
 * neste field (só `messages`, `smb_message_echoes`, `history` e
 * `smb_app_state_sync`), e não havia uma linha de código lendo `account_update`
 * em lugar nenhum. O sintoma chegava como "conectou e não funciona", dias
 * depois, longe da causa.
 *
 * A Meta reconecta sozinha quando o cliente termina o cadastro no aparelho
 * novo — mas **só se o app estiver inscrito neste field**. Ou seja, a
 * assinatura não é só diagnóstico: é o que faz a recuperação automática
 * acontecer.
 *
 * ## O que fazemos com cada evento
 *
 * | evento | o que houve | conexão |
 * |---|---|---|
 * | `ACCOUNT_OFFBOARDED` | trocou de celular / reinstalou o app | `DISCONNECTED` |
 * | `ACCOUNT_RECONNECTED` | a Meta terminou de reconectar | `CONNECTED` |
 * | qualquer outro | mudança de verificação, violação, parceiro | só log |
 *
 * Marcar `DISCONNECTED` não é cosmético: é o que **para os envios**, como a
 * documentação manda ("pause any pending Cloud API message sends... as they
 * fail while reonboarding is in progress"). O `ActionsWebhookService` já
 * recusa agir fora de `CONNECTED`, e o disparo de campanha do `queues.ts`
 * também — os dois passam a respeitar isto de graça.
 *
 * Evento desconhecido **não** mexe no status. A Meta acrescenta evento novo
 * sem avisar, e derrubar uma conexão viva por causa de um nome que ainda não
 * conhecemos é o inverso do que este handler existe para fazer.
 */

/** O cliente foi desconectado da nuvem (troca de aparelho, reinstalação). */
export const EVENTO_OFFBOARD = "ACCOUNT_OFFBOARDED";

/** A Meta terminou de reconectar o companion sozinha. */
export const EVENTO_RECONECTADO = "ACCOUNT_RECONNECTED";

/**
 * Qual status a conexão passa a ter, ou `null` quando o evento não é sobre
 * isso. Separada do resto para poder ser testada sem banco nem socket.
 */
export const statusDoEvento = (evento?: string | null): string | null => {
  if (evento === EVENTO_OFFBOARD) return "DISCONNECTED";
  if (evento === EVENTO_RECONECTADO) return "CONNECTED";
  return null;
};

interface AccountUpdateValue {
  event?: string;
  phone_number?: string;
  ban_info?: unknown;
  violation_info?: unknown;
  [key: string]: unknown;
}

const HandleAccountUpdate = async (
  wabaId: string,
  value: AccountUpdateValue
): Promise<void> => {
  const evento = value?.event;

  /*
   * A busca é por WABA e não por número: o payload de offboard traz só o
   * `entry.id` (a WABA). Uma WABA pode ter mais de um número — a Ritech tem
   * Varejo e Atacado —, então o `phone_number`, quando vem, estreita.
   */
  const where: any = { officialWabaId: wabaId, channel: "official" };
  if (value?.phone_number) {
    where[Op.or] = [
      { officialPhoneNumberId: value.phone_number },
      // O payload manda o número legível em alguns eventos e o id em outros;
      // aceitar os dois evita não achar a conexão por causa do formato.
      { number: String(value.phone_number).replace(/\D/g, "") }
    ];
  }

  let conexoes = await Whatsapp.findAll({ where });

  /*
   * Não achou com o filtro de número? Vale a WABA inteira.
   *
   * Perder o evento é pior do que aplicá-lo a mais de uma conexão da mesma
   * WABA: o que está em jogo é avisar que o cliente caiu, e uma conexão marcada
   * como desconectada se conserta com um clique — enquanto um offboard não
   * notado só aparece quando o lojista reclama que parou de chegar mensagem.
   */
  if (!conexoes.length && value?.phone_number) {
    conexoes = await Whatsapp.findAll({
      where: { officialWabaId: wabaId, channel: "official" }
    });
  }

  if (!conexoes.length) {
    logger.warn(
      `[account_update] evento "${evento || "(sem evento)"}" da waba ${wabaId} sem conexão correspondente no CRM`
    );
    return;
  }

  const status = statusDoEvento(evento);

  if (!status) {
    logger.info(
      `[account_update] waba ${wabaId}: evento "${evento || "(sem evento)"}" recebido e não tratado (${conexoes.length} conexão(ões))`
    );
    return;
  }

  for (const conexao of conexoes) {
    await conexao.update({ status });
    if (status === "DISCONNECTED") conexaoCaiu(conexao.id, `Meta: ${evento}`);
    else conexaoVoltou(conexao.id);

    logger.warn(
      `[account_update] conexão ${conexao.id} ("${conexao.name}", empresa ${conexao.companyId}) → ${status} pelo evento ${evento}`
    );

    /*
     * O aviso à tela é best-effort: script de linha de comando não tem
     * `getIO()` inicializado, e um erro ao AVISAR não pode desfazer o que já
     * foi gravado. Quem estiver com a página aberta vê no F5.
     */
    try {
      const io = getIO();
      io.to(`company-${conexao.companyId}-mainchannel`).emit(
        `company-${conexao.companyId}-whatsapp`,
        { action: "update", whatsapp: conexao }
      );
    } catch (err) {
      logger.warn(`[account_update] socket indisponível: ${err}`);
    }
  }
};

export default HandleAccountUpdate;
