import { Op } from "sequelize";
import AutomationWebhook from "../../models/AutomationWebhook";

/**
 * Os webhooks de automação (IA) de uma empresa.
 *
 * Esta é a implementação ÚNICA de "para onde vai o evento desta empresa/desta
 * conexão". A usam o `DispatchAutomationWebhook` (que dispara) e o
 * `EnviarFichaAoAgenteService` (que deriva daqui o endereço da ficha). Com duas
 * leituras, uma acharia um endereço que a outra não acha, e o sintoma seria "o
 * agente recebe o evento mas não recebe a ficha", longe da causa.
 */
const ListAutomationWebhooksService = async (
  companyId: number
): Promise<AutomationWebhook[]> =>
  AutomationWebhook.findAll({
    where: { companyId },
    order: [
      // Os globais primeiro, e depois por conexão: é a ordem em que a tela
      // desenha, e a ordem em que os logs saem.
      ["whatsappId", "ASC NULLS FIRST"] as any,
      ["id", "ASC"]
    ]
  });

/**
 * Os endereços que devem receber um evento acontecido NESTA conexão.
 *
 * É a UNIÃO de dois conjuntos, e a união é o ponto:
 *
 * - os webhooks **daquela conexão** — é o que faz cada agente receber só o que
 *   é dele, e o motivo de a tabela existir;
 * - os webhooks **globais** (`whatsappId` nulo), que valem para tudo — é o
 *   comportamento que as 16 empresas já tinham, e é onde mora um n8n que
 *   escuta a operação inteira.
 *
 * Sem a união, ligar um agente numa conexão específica **desligaria** o n8n
 * global daquela conexão sem ninguém pedir.
 *
 * `whatsappId` ausente (evento que não sabe de qual conexão veio) recebe só os
 * globais: mandar para todas as conexões um evento que não se sabe de quem é
 * acordaria o agente errado.
 */
export const webhooksParaAConexao = async (
  companyId: number,
  whatsappId?: number | null
): Promise<AutomationWebhook[]> =>
  AutomationWebhook.findAll({
    where: {
      companyId,
      whatsappId: whatsappId
        ? { [Op.or]: [{ [Op.is]: null }, { [Op.eq]: whatsappId }] }
        : ({ [Op.is]: null } as any)
    },
    order: [["id", "ASC"]]
  });

export default ListAutomationWebhooksService;
