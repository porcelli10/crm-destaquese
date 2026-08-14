import * as Sentry from "@sentry/node";

import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { requestSmbAppData } from "./whatsappOfficialApi";
import { HISTORICO, janelaAberta } from "../../helpers/historySync";

/**
 * Pede à Meta os contatos e o histórico do app WhatsApp Business logo após o
 * onboarding da Coexistência.
 *
 * **Contatos primeiro, histórico depois**, e a ordem não é estética: o
 * `thread.id` que vem no histórico é só um telefone, sem nome. Rodando os
 * contatos antes, a conversa importada assenta em contato já nomeado; ao
 * contrário, seis meses de histórico entram com o número no lugar do nome — e
 * não há segunda chance para corrigir, porque o pedido é de uma vez só.
 *
 * **Best-effort.** Falhar aqui não pode derrubar a criação da conexão: o
 * cliente ficaria sem CRM por causa de um histórico que é um extra. O que
 * falha fica registrado no estado e no log.
 */
const PedirDadosDoAppService = async (whatsapp: Whatsapp): Promise<void> => {
  if (whatsapp.channel !== "official" || !whatsapp.officialCoexistence) return;

  if (!whatsapp.officialPhoneNumberId || !whatsapp.officialAccessToken) {
    logger.warn(
      `Histórico: conexão ${whatsapp.id} sem credencial oficial — pedido não enviado`
    );
    return;
  }

  // Pedir de novo não recupera o que o primeiro pedido não trouxe, e gastaria
  // a única chance daquele onboarding.
  //
  // **`falhou` NÃO entra nesta lista, de propósito.** Ele significa que a Meta
  // recusou a chamada (400, rede, token sem escopo) — ou seja, o pedido nunca
  // chegou a ser aceito e a chance única continua intacta. Tratá-lo como
  // definitivo trancaria a porta por causa de uma falha transitória, e a
  // janela de 24h passaria sem que ninguém pudesse tentar de novo.
  const ESTADOS_DEFINITIVOS: string[] = [
    HISTORICO.PEDIDO,
    HISTORICO.RECEBIDO,
    HISTORICO.RECUSADO,
    HISTORICO.EXPIRADO
  ];

  if (ESTADOS_DEFINITIVOS.includes(whatsapp.historySyncStatus)) {
    logger.info(
      `Histórico: conexão ${whatsapp.id} já está em "${whatsapp.historySyncStatus}" — nada a pedir`
    );
    return;
  }

  if (!janelaAberta(whatsapp.createdAt)) {
    await whatsapp.update({ historySyncStatus: HISTORICO.EXPIRADO });
    logger.warn(
      `Histórico: janela de 24h da conexão ${whatsapp.id} já fechou — só com offboard e novo Embedded Signup`
    );
    return;
  }

  try {
    await requestSmbAppData(whatsapp, "smb_app_state_sync");
    logger.info(`Contatos do app pedidos para a conexão ${whatsapp.id}`);
  } catch (err) {
    // Contato é o "nice to have" dos dois: sem ele o histórico ainda entra,
    // só com o número no lugar do nome. Não impede o pedido do histórico.
    Sentry.captureException(err);
    logger.error(
      `Falha ao pedir os contatos do app (conexão ${whatsapp.id}): ${err}`
    );
  }

  try {
    await requestSmbAppData(whatsapp, "history");
    await whatsapp.update({
      historySyncStatus: HISTORICO.PEDIDO,
      historySyncRequestedAt: new Date()
    });
    logger.info(
      `Histórico pedido para a conexão ${whatsapp.id}. A resposta não diz se o cliente aprovou — quem conta é o webhook "history".`
    );
  } catch (err) {
    Sentry.captureException(err);
    await whatsapp.update({ historySyncStatus: HISTORICO.FALHOU });
    logger.error(
      `Falha ao pedir o histórico (conexão ${whatsapp.id}): ${err}`
    );
  }
};

export default PedirDadosDoAppService;
