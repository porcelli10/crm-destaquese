import SendTemplateMessageIaSolution from "../IaSolutionServices/SendTemplateMessageIaSolution";
import SendTemplateMessageOfficial from "../WABAServices/SendTemplateMessageOfficial";
import TemplateMedia from "../../models/TemplateMedia";
import AppError from "../../errors/AppError";
import { AutorDaMensagem } from "../../helpers/autorDaMensagem";
import {
  midiaDoCabecalhoCadastrado,
  MidiaDoHistorico
} from "../../helpers/midiaDoHistoricoDoTemplate";
import {
  comCabecalhoDeMidia,
  jaTemCabecalho,
  type FormatoDeMidia
} from "../../helpers/cabecalhoDeMidiaDoTemplate";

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
  /**
   * O que a tela precisa para desenhar a mensagem além do corpo — hoje, os
   * cards de um carrossel (`{ carrossel: [...] }`). Vai para `Messages.dataJson`.
   */
  dataJson?: string;
  /**
   * Quem está mandando. Automação, campanha, cobrança, funil e O.S. passam
   * `AUTOR_SISTEMA`: sem isso o agente de IA recebe o template como `fromMe`
   * sem origem e se pausa achando que um atendente assumiu.
   */
  autor?: AutorDaMensagem;
  /**
   * O arquivo que vai no cabeçalho, para o histórico mostrar o que o cliente
   * recebeu. Quem monta o cabeçalho na mão (a O.S.) passa o seu; o cabeçalho
   * cadastrado em `TemplateMedia` é preenchido aqui.
   */
  midiaDoHistorico?: MidiaDoHistorico;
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
/**
 * O cabeçalho de mídia do template, quando ele tem um.
 *
 * Aqui, e não em cada chamador, porque template com cabeçalho de mídia enviado
 * SEM o parâmetro é recusado pela Meta — e quem dispara template no CRM são
 * seis caminhos diferentes (modal do atendimento, disparo para número novo,
 * campanha, automação do Kanban, régua de cobrança e a API externa que o agente
 * usa no follow-up). Repetir a montagem em cada um garantiria que um deles
 * ficasse de fora, e o sintoma seria "esse template não sai", longe da causa.
 *
 * Best-effort de propósito: erro de leitura aqui não pode derrubar o envio de um
 * template que talvez nem tenha mídia. Sem registro, `components` segue intacto.
 */
const cabecalhoDoTemplate = async (
  params: EnvioDeTemplate
): Promise<{ components?: any[]; midia?: MidiaDoHistorico }> => {
  const semMudar = { components: params.components, midia: params.midiaDoHistorico };
  if (jaTemCabecalho(params.components)) return semMudar;
  // Carrossel: a mídia vai DENTRO de cada card, e um `header` no topo faria a
  // Meta recusar o envio.
  if ((params.components || []).some(c => String(c?.type || "").toLowerCase() === "carousel")) {
    return semMudar;
  }
  try {
    const midia = await TemplateMedia.findOne({
      where: {
        whatsappId: params.ticket?.whatsappId,
        templateName: params.templateName,
        language: params.languageCode,
        // Só o cabeçalho de template comum. As linhas com `cardIndex` são as
        // mídias dos cards de um carrossel, e injetar uma delas como `header`
        // faria a Meta recusar o envio.
        cardIndex: null
      }
    });
    if (!midia) return semMudar;
    return {
      components: comCabecalhoDeMidia(
        params.components,
        midia.format as FormatoDeMidia,
        midia.mediaUrl
      ),
      midia:
        params.midiaDoHistorico ||
        midiaDoCabecalhoCadastrado(midia.format, midia.getDataValue("fileName"))
    };
  } catch (err) {
    return semMudar;
  }
};

const EnviarTemplatePeloCanal = async (
  params: EnvioDeTemplate
): Promise<string | undefined> => {
  /*
   * Canal que não envia template (Instagram, Facebook, WhatsApp não oficial)
   * caía no envio oficial sem número: o endereço virava `//messages` e o erro
   * saía como ECONNREFUSED ::1:80, sem dizer o motivo (CB iPhones, 06/11).
   * Canal desconhecido (quem chama sem o `whatsapp` carregado) segue como antes.
   */
  const canal = params.ticket?.whatsapp?.channel;
  if (canal && !CANAIS_COM_TEMPLATE.includes(canal)) {
    throw new AppError("ERR_CANAL_SEM_TEMPLATE", 400);
  }

  const { components, midia } = await cabecalhoDoTemplate(params);
  const comMidia = { ...params, components, midiaDoHistorico: midia };

  if (params.ticket?.whatsapp?.channel === "iasolution") {
    await SendTemplateMessageIaSolution(comMidia);
    return undefined;
  }

  // O wamid volta para quem precisa casar a recusa que a Meta manda depois
  // (a campanha). Os outros chamadores ignoram.
  return SendTemplateMessageOfficial(comMidia);
};

export default EnviarTemplatePeloCanal;
