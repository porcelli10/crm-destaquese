import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import Contact from "../../models/Contact";
import Schedule from "../../models/Schedule";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import formatBody from "../../helpers/Mustache";
import { AutorDaMensagem } from "../../helpers/autorDaMensagem";
import { montarComponentesDoCorpo } from "../../helpers/variaveisDeTemplate";
import {
  lerVariaveisDoAgendamento,
  variavelVazia
} from "../../helpers/templateDoAgendamento";
import EnviarTemplatePeloCanal, {
  CANAIS_COM_TEMPLATE
} from "../TemplateServices/EnviarTemplatePeloCanal";
import FindOrCreateTicketService from "../TicketServices/FindOrCreateTicketService";
import ShowTicketService from "../TicketServices/ShowTicketService";

/**
 * O atendimento por onde o template agendado sai.
 *
 * - Agendado de dentro de uma conversa: o próprio atendimento.
 * - Agendado pela tela de Agendamentos (só o contato): a conexão da última
 *   conversa dele que aceita template; sem nenhuma, a conexão de template da
 *   empresa (a padrão primeiro). O atendimento é achado ou aberto nela — o
 *   cliente vai responder, e a resposta precisa ter onde cair.
 */
const atendimentoDoEnvio = async (schedule: Schedule): Promise<Ticket> => {
  if (schedule.ticketId) {
    return ShowTicketService(schedule.ticketId, schedule.companyId);
  }

  const contato = await Contact.findOne({
    where: { id: schedule.contactId, companyId: schedule.companyId }
  });
  if (!contato) throw new AppError("ERR_NO_CONTACT_FOUND", 404);

  const ultimo = await Ticket.findOne({
    where: { contactId: contato.id, companyId: schedule.companyId },
    include: [
      {
        model: Whatsapp,
        as: "whatsapp",
        attributes: ["id", "channel"],
        where: { channel: { [Op.in]: CANAIS_COM_TEMPLATE } },
        required: true
      }
    ],
    order: [["updatedAt", "DESC"]]
  });

  let whatsappId = ultimo?.whatsappId;
  if (!whatsappId) {
    const conexao = await Whatsapp.findOne({
      where: {
        companyId: schedule.companyId,
        channel: { [Op.in]: CANAIS_COM_TEMPLATE }
      },
      order: [
        ["isDefault", "DESC"],
        ["id", "ASC"]
      ]
    });
    if (!conexao) {
      throw new AppError(
        "Nenhuma conexão desta empresa envia template (só a API oficial do WhatsApp envia).",
        400
      );
    }
    whatsappId = conexao.id;
  }

  const base = await FindOrCreateTicketService(
    contato,
    whatsappId,
    0,
    schedule.companyId
  );
  return ShowTicketService(base.id, schedule.companyId);
};

/**
 * Manda o template de um agendamento. LANÇA na falha — quem chama (o job)
 * marca o agendamento como ERRO.
 *
 * Os valores das variáveis aceitam as variáveis do contato (`{{firstName}}`,
 * `{{name}}`…), resolvidas aqui, no envio. O corpo gravado no histórico vem da
 * própria Meta (o sender busca o texto do modelo quando não recebe um).
 */
const EnviarTemplateAgendadoService = async (
  schedule: Schedule,
  autor: AutorDaMensagem
): Promise<void> => {
  const ticket = await atendimentoDoEnvio(schedule);

  const gravadas = lerVariaveisDoAgendamento(schedule.templateVariables);
  const variaveis: Record<string, string> = {};
  Object.keys(gravadas).forEach(chave => {
    variaveis[chave] = formatBody(String(gravadas[chave] ?? ""), ticket.contact);
  });

  const vazia = variavelVazia(variaveis);
  if (vazia) {
    throw new AppError(
      `A variável {{${vazia}}} do template ficou vazia para este contato.`,
      400
    );
  }

  await EnviarTemplatePeloCanal({
    ticket,
    templateName: schedule.templateName,
    languageCode: schedule.templateLanguage || "pt_BR",
    components: montarComponentesDoCorpo(variaveis),
    autor
  });
};

export default EnviarTemplateAgendadoService;
