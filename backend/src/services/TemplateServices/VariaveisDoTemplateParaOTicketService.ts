import Contact from "../../models/Contact";
import TicketCustomField from "../../models/TicketCustomField";
import {
  chaveDoCampoDoCard,
  componentesPorContato
} from "../../helpers/variaveisDaCampanha";

/**
 * As variáveis `{{n}}` de um template disparado por AUTOMAÇÃO (ação de coluna
 * do Kanban, passo do funil), resolvidas contra um atendimento.
 *
 * A configuração é a mesma da campanha (`helpers/variaveisDaCampanha`), com
 * uma origem a mais: `card`, que lê um campo personalizado do card
 * (`TicketCustomFields`) pelo NOME — "Valor da promoção", "Cupom". É assim que
 * um valor que não é do contato chega ao template: alguém preenche o campo no
 * card, e o envio o lê.
 *
 * Os campos do card só são consultados quando alguma variável os usa.
 */
const VariaveisDoTemplateParaOTicketService = async (
  mapaBruto: unknown,
  ticket: any
): Promise<{ ok: boolean; components?: any[]; motivo?: string }> => {
  let mapa: any = mapaBruto;
  if (typeof mapaBruto === "string") {
    try {
      mapa = JSON.parse(mapaBruto);
    } catch {
      mapa = null;
    }
  }
  if (!mapa || typeof mapa !== "object" || !Object.keys(mapa).length) {
    return { ok: true };
  }

  const contato =
    ticket?.contact ||
    (ticket?.contactId ? await Contact.findByPk(ticket.contactId) : null);

  const usaCard = Object.values(mapa).some((c: any) => c?.origem === "card");
  let camposDoCard: Record<string, string> = {};
  if (usaCard && ticket?.id) {
    const campos = await TicketCustomField.findAll({
      where: { ticketId: ticket.id, companyId: ticket.companyId },
      attributes: ["name", "value"]
    });
    camposDoCard = campos.reduce((acc, campo) => {
      acc[chaveDoCampoDoCard(campo.name)] = String(campo.value ?? "");
      return acc;
    }, {} as Record<string, string>);
  }

  return componentesPorContato(mapa, {
    name: contato?.name,
    number: contato?.number,
    camposDoCard
  });
};

export default VariaveisDoTemplateParaOTicketService;
