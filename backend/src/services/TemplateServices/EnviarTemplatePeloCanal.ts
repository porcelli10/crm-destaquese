import SendTemplateMessageIaSolution from "../IaSolutionServices/SendTemplateMessageIaSolution";
import SendTemplateMessageOfficial from "../WABAServices/SendTemplateMessageOfficial";

/**
 * Canais que suportam message template.
 *
 * `uazapi` e `hub` não têm HSM, e o Instagram **não tem template nenhum**: lá,
 * passadas as 24h, não existe forma de reabrir a conversa — nem pagando.
 * Acrescentar um deles aqui faria o CRM oferecer um caminho que sempre falha.
 */
export const CANAIS_COM_TEMPLATE = ["official", "iasolution"];

export interface EnvioDeTemplate {
  ticket: any;
  templateName: string;
  languageCode: string;
  components?: any[];
  previewBody?: string;
}

/**
 * Manda um template pelo serviço do canal do ticket. **A implementação única.**
 *
 * Era um `if (channel === "iasolution")` privado dentro do
 * `OfficialTemplateController`, copiado para dentro do
 * `ExecuteAutomationActionsService` quando a automação do Kanban passou a
 * disparar template. Duas cópias já divergiam no que é silencioso: só a do
 * controller conhece `CANAIS_COM_TEMPLATE`, então a automação apontada para uma
 * conexão `uazapi` caía no sender oficial e falhava com erro de token, longe da
 * causa. A cobrança seria a terceira cópia.
 */
const EnviarTemplatePeloCanal = async (
  params: EnvioDeTemplate
): Promise<void> => {
  if (params.ticket?.whatsapp?.channel === "iasolution") {
    await SendTemplateMessageIaSolution(params);
    return;
  }

  await SendTemplateMessageOfficial(params);
};

export default EnviarTemplatePeloCanal;
