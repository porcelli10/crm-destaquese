import Ticket from "../models/Ticket";
import Whatsapp from "../models/Whatsapp";
import { logger } from "../utils/logger";

/**
 * A conexão por onde o template de um ticket sai.
 *
 * Quase sempre é `ticket.whatsappId`. Mas há tickets SEM conexão: a
 * sincronização de histórico da API oficial (`HandleHistorySync`) cria o
 * ticket do contato importado com `whatsappId: null`, e só o "adota" para a
 * conexão quando o contato escreve. Medido em 09/11/2026: 1.849 dos 4.205
 * tickets da empresa 1 estavam assim — e milhares em outras empresas.
 *
 * Até então, template para um ticket desses morria aqui com
 * `ERR_SENDING_WAPP_MSG` ("verifique a página de conexões") ANTES de chegar à
 * Meta — a conexão estava perfeita; o ticket é que não apontava para ela. O
 * sintoma apareceu na automação do Kanban (coluna "Follow up - Cadencia",
 * empresa 1, 09/11/2026): o SMS da mesma automação saía e o template não.
 *
 * Sem conexão no ticket, usa-se a conexão OFICIAL conectada da empresa (a
 * padrão primeiro) — template só existe na API oficial — e tenta-se gravar
 * essa conexão no ticket para o próximo envio não repetir a busca. A gravação
 * é best-effort: existe a restrição única (contactId, companyId, whatsappId),
 * e quando o contato já tem outro ticket nessa conexão o update falha; o envio
 * segue mesmo assim, porque a mensagem é o que importa ao cliente.
 */
const conexaoOficialDoTicket = async (
  ticket: Ticket
): Promise<Whatsapp | null> => {
  if (ticket.whatsappId) {
    return Whatsapp.findByPk(ticket.whatsappId);
  }

  const whatsapp = await Whatsapp.findOne({
    where: { companyId: ticket.companyId, channel: "official", status: "CONNECTED" },
    order: [["isDefault", "DESC"], ["id", "ASC"]]
  });
  if (!whatsapp) return null;

  try {
    await ticket.update({ whatsappId: whatsapp.id });
  } catch (err: any) {
    logger.warn(
      `[template] ticket ${ticket.id} (empresa ${ticket.companyId}) sem conexão: template sai pela ${whatsapp.id}, mas o ticket não pôde ser vinculado (${err?.message || err})`
    );
  }
  return whatsapp;
};

export default conexaoOficialDoTicket;
