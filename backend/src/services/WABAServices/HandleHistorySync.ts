import * as Sentry from "@sentry/node";

import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";
import Whatsapp from "../../models/Whatsapp";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import CreateOrUpdateContactService from "../ContactServices/CreateOrUpdateContactService";
import GravarMensagemDoHistorico, {
  MensagemDoHistorico
} from "./GravarMensagemDoHistorico";
import { HISTORICO, ERRO_HISTORICO_RECUSADO } from "../../helpers/historySync";

/**
 * Importação do histórico do app WhatsApp Business (Coexistência).
 *
 * A Meta entrega até **180 dias** de conversa em três fases (dia 0–1, 1–90 e
 * 90–180), cada uma em um ou mais "chunks", depois que pedimos pelo
 * `POST /{phone-number-id}/smb_app_data`. Grupos não vêm, e mídia com mais de
 * 14 dias vem como marcador.
 *
 * O que entra por aqui é **conversa antiga**, não atendimento novo. Por isso
 * nada deste caminho acorda o agente de IA, dispara automação de Kanban, abre
 * ticket em "Aguardando" ou manda mensagem para o cliente.
 */

/**
 * Resolve a conexão pelo `phone_number_id`.
 *
 * **Sem o fallback de "a única conexão oficial"** que o webhook de mensagens
 * tem. Lá ele existe porque o botão "Testar" da Meta manda um id fictício;
 * aqui, cair na conexão errada gravaria seis meses de conversa de uma empresa
 * dentro de outra — calado.
 */
const resolverConexao = async (value: any): Promise<Whatsapp | null> => {
  const phoneNumberId = value?.metadata?.phone_number_id;
  if (!phoneNumberId) return null;

  const whatsapp = await Whatsapp.findOne({
    where: { officialPhoneNumberId: phoneNumberId, channel: "official" }
  });

  if (!whatsapp) {
    logger.warn(
      `Histórico: webhook para phone_number_id ${phoneNumberId} sem conexão correspondente — ignorado`
    );
  }
  return whatsapp;
};

/**
 * Acha o atendimento em que a conversa importada deve entrar.
 *
 * **Nunca passa pelo `FindOrCreateTicketService`**: ele reabre em "pending"
 * todo ticket fechado que recebe mensagem, e isso despejaria centenas de
 * conversas antigas na aba Aguardando dos atendentes.
 *
 * Ticket que já existe é reaproveitado **sem tocar em status nem em
 * `unreadMessages`** — a conversa importada tem de aparecer junto da real, não
 * criar uma segunda linha para o mesmo contato.
 */
const acharOuCriarTicket = async (
  contact: Contact,
  whatsapp: Whatsapp,
  primeiraMensagemEm: Date
): Promise<Ticket> => {
  const existente = await Ticket.findOne({
    where: {
      contactId: contact.id,
      companyId: whatsapp.companyId,
      whatsappId: whatsapp.id
    },
    order: [["id", "DESC"]]
  });

  if (existente) return existente;

  return Ticket.create(
    {
      contactId: contact.id,
      companyId: whatsapp.companyId,
      whatsappId: whatsapp.id,
      // Fechado: é histórico, não fila de trabalho.
      status: "closed",
      isGroup: false,
      unreadMessages: 0,
      importedHistory: true,
      createdAt: primeiraMensagemEm,
      updatedAt: primeiraMensagemEm
    } as any,
    { silent: true }
  );
};

const dataDaPrimeira = (mensagens: MensagemDoHistorico[]): Date => {
  const timestamps = mensagens
    .map(m => Number(m?.timestamp))
    .filter(t => Number.isFinite(t) && t > 0);
  if (!timestamps.length) return new Date();
  return new Date(Math.min(...timestamps) * 1000);
};

/**
 * Webhook `history`. Um único payload pode descrever milhares de mensagens —
 * a própria Meta avisa —, então quem chama já respondeu 200 e isto roda fora
 * da requisição.
 */
export const HandleHistorySync = async (value: any): Promise<void> => {
  const whatsapp = await resolverConexao(value);
  if (!whatsapp) return;

  // O cliente recusou compartilhar na tela do Embedded Signup. Não é falha
  // nossa e não adianta pedir de novo: o pedido é de uma vez só.
  const recusa = (value?.errors || []).find(
    (e: any) => Number(e?.code) === ERRO_HISTORICO_RECUSADO
  );
  if (recusa) {
    await whatsapp.update({ historySyncStatus: HISTORICO.RECUSADO });
    logger.info(
      `Histórico da conexão ${whatsapp.id}: o cliente recusou compartilhar (${recusa.title || recusa.code})`
    );
    return;
  }

  if (!Array.isArray(value?.history)) return;

  const telefoneDaEmpresa = value?.metadata?.display_phone_number || "";
  let gravadas = 0;
  let puladas = 0;

  for (const bloco of value.history) {
    const { phase, chunk_order: chunk, progress } = bloco?.metadata || {};

    for (const thread of bloco?.threads || []) {
      try {
        const numero = String(thread?.id || "").replace(/\D/g, "");
        const mensagens: MensagemDoHistorico[] = thread?.messages || [];
        if (!numero || !mensagens.length) continue;

        // O nome vem do `smb_app_state_sync` (contatos), que roda antes. Aqui
        // o thread traz só o telefone — e o serviço NÃO renomeia contato que
        // já existe, então ninguém perde o nome que já tinha.
        const contact = await CreateOrUpdateContactService({
          name: numero,
          number: numero,
          isGroup: false,
          companyId: whatsapp.companyId,
          whatsappId: whatsapp.id
        });

        const ticket = await acharOuCriarTicket(
          contact,
          whatsapp,
          dataDaPrimeira(mensagens)
        );

        for (const msg of mensagens) {
          const gravou = await GravarMensagemDoHistorico({
            msg,
            ticket,
            contact,
            whatsapp,
            companyId: whatsapp.companyId,
            telefoneDaEmpresa
          });
          if (gravou) gravadas++;
          else puladas++;
        }
      } catch (err) {
        // Uma conversa problemática não pode derrubar a importação inteira:
        // a Meta não reenvia o chunk, e o que já foi gravado se perderia.
        Sentry.captureException(err);
        logger.error(
          `Histórico da conexão ${whatsapp.id}: falha na conversa ${thread?.id}: ${err}`
        );
      }
    }

    logger.info(
      `Histórico da conexão ${whatsapp.id}: fase ${phase}, chunk ${chunk}, ${progress}% — ${gravadas} gravadas, ${puladas} puladas`
    );
  }

  if (whatsapp.historySyncStatus !== HISTORICO.RECEBIDO) {
    await whatsapp.update({ historySyncStatus: HISTORICO.RECEBIDO });
  }

  // UM aviso por chunk, não por mensagem: é o que faz a lista de atendimentos
  // se atualizar sem inundar o painel de todo mundo.
  if (gravadas > 0) {
    getIO()
      .to(`company-${whatsapp.companyId}-mainchannel`)
      .emit(`company-${whatsapp.companyId}-ticket`, { action: "reload" });
  }
};

/**
 * Webhook `smb_app_state_sync` — os contatos da agenda do app.
 *
 * Roda ANTES do histórico de propósito: o `thread.id` do histórico é só um
 * telefone, sem nome. Sem os contatos primeiro, seis meses de conversa entram
 * com o número no lugar do nome, e não há como corrigir depois.
 */
export const HandleSmbAppStateSync = async (value: any): Promise<void> => {
  const whatsapp = await resolverConexao(value);
  if (!whatsapp) return;

  const itens = value?.state_sync || [];
  let criados = 0;

  for (const item of itens) {
    try {
      const dados = item?.contact || item;
      const numero = String(dados?.phone_number || "").replace(/\D/g, "");
      if (!numero) continue;

      const nome =
        dados?.full_name || dados?.first_name || dados?.name || numero;

      await CreateOrUpdateContactService({
        name: nome,
        number: numero,
        isGroup: false,
        companyId: whatsapp.companyId,
        whatsappId: whatsapp.id
      });
      criados++;
    } catch (err) {
      Sentry.captureException(err);
      logger.error(
        `Contatos do app (conexão ${whatsapp.id}): falha em um contato: ${err}`
      );
    }
  }

  logger.info(
    `Contatos do app: ${criados} de ${itens.length} processados na conexão ${whatsapp.id}`
  );
};

export default HandleHistorySync;
