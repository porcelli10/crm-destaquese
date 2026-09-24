import * as Sentry from "@sentry/node";
import { Op } from "sequelize";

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

  // Conexão do SaaS de agentes (só ponte): nem histórico nem contatos do app
  // do celular podem ser gravados aqui. O SaaS não usa nenhum dos dois.
  if (whatsapp?.somentePonte) {
    logger.info(
      `Histórico: conexão ${whatsapp.id} é só ponte — ignorado`
    );
    return null;
  }
  return whatsapp;
};

/**
 * Conexões da MESMA empresa que atendem o MESMO número.
 *
 * Reconectar a Coexistência (offboard + Embedded Signup novo) grava uma linha
 * NOVA em `Whatsapps`: o número é o mesmo, o id não. É por isso que o
 * atendimento do contato não está no id de hoje.
 */
const conexoesDoMesmoNumero = async (whatsapp: Whatsapp): Promise<number[]> => {
  if (!whatsapp.officialPhoneNumberId) return [];

  const irmas = await Whatsapp.findAll({
    where: {
      companyId: whatsapp.companyId,
      officialPhoneNumberId: whatsapp.officialPhoneNumberId
    },
    attributes: ["id"]
  });

  return irmas.map(w => w.id).filter(id => id !== whatsapp.id);
};

/**
 * A empresa tem uma conexão só? É o que decide se dá para adotar atendimento
 * órfão: órfão não guarda por qual número ele passou, então onde há mais de um
 * a adoção seria um palpite — e o palpite errado junta a conversa do Varejo
 * com a do Atacado, num ticket só.
 */
const temUmaConexaoSo = async (whatsapp: Whatsapp): Promise<boolean> => {
  const quantas = await Whatsapp.count({
    where: { companyId: whatsapp.companyId }
  });
  return quantas <= 1;
};

/**
 * Aponta para a conexão de hoje um atendimento que ficou para trás.
 *
 * **`silent`**: a lista de atendimentos ordena por `updatedAt`, e mexer nele
 * faria milhares de conversas antigas pularem para o topo. Status,
 * `unreadMessages` e `lastMessage` também ficam como estavam — a conversa
 * importada entra junto da real, nunca a reabre.
 *
 * **Por que isto não esbarra no índice único.** `Tickets` tem
 * `UNIQUE (contactId, companyId, whatsappId)`: o contato só pode ter UM
 * atendimento por conexão — é essa a razão de a busca original ser escopada
 * pelo `whatsappId`. A adoção só é alcançada depois de o degrau 1 não achar
 * nada na conexão de hoje, ou seja, com a vaga comprovadamente livre. Quem
 * inverter essa ordem leva violação de índice: aconteceu no script de acerto
 * do passado, que adotava antes de apagar o ticket importado.
 */
const adotarTicket = async (
  ticket: Ticket,
  whatsapp: Whatsapp
): Promise<Ticket> => {
  const antes = ticket.whatsappId;
  await ticket.update({ whatsappId: whatsapp.id }, { silent: true });
  logger.info(
    `Histórico: atendimento ${ticket.id} adotado pela conexão ${whatsapp.id} (estava em ${antes ?? "nenhuma"})`
  );
  return ticket;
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
 *
 * **A busca tem três degraus, e não um.** Procurar só pelo `whatsappId` de
 * hoje era o bastante enquanto a conexão fosse a mesma de sempre; como toda
 * reconexão nasce com id novo, o ticket real do contato ficava invisível e o
 * import criava um SEGUNDO atendimento para a mesma pessoa — quebrando
 * justamente a promessa do parágrafo acima. Medido em 2026-08-24, antes da
 * correção: **168 contatos** com a conversa partida na empresa 10.
 *
 * A ordem importa: número é mais específico que ausência de número.
 *
 * 1. atendimento na **mesma conexão**;
 * 2. senão, em outra conexão com o **mesmo `officialPhoneNumberId`** — mesmo
 *    número, id antigo;
 * 3. senão, atendimento **órfão** (`whatsappId` nulo, da conexão apagada),
 *    e só onde não há dois números para confundir.
 */
const acharOuCriarTicket = async (
  contact: Contact,
  whatsapp: Whatsapp,
  primeiraMensagemEm: Date
): Promise<Ticket> => {
  const doContato = {
    contactId: contact.id,
    companyId: whatsapp.companyId
  };
  const maisRecente: any = { order: [["id", "DESC"]] };

  const mesmaConexao = await Ticket.findOne({
    where: { ...doContato, whatsappId: whatsapp.id },
    ...maisRecente
  });
  if (mesmaConexao) return mesmaConexao;

  const irmas = await conexoesDoMesmoNumero(whatsapp);
  if (irmas.length) {
    const mesmoNumero = await Ticket.findOne({
      where: { ...doContato, whatsappId: { [Op.in]: irmas } },
      ...maisRecente
    });
    if (mesmoNumero) return adotarTicket(mesmoNumero, whatsapp);
  }

  if (await temUmaConexaoSo(whatsapp)) {
    const orfao = await Ticket.findOne({
      where: { ...doContato, whatsappId: null },
      ...maisRecente
    });
    if (orfao) return adotarTicket(orfao, whatsapp);
  }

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
