import Whatsapp from "../../models/Whatsapp";
import CreateOrUpdateContactService from "../ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService from "../TicketServices/FindOrCreateTicketService";
import ShowTicketService from "../TicketServices/ShowTicketService";
import EnviarTemplatePeloCanal, {
  CANAIS_COM_TEMPLATE
} from "../TemplateServices/EnviarTemplatePeloCanal";
import SendEmailService from "../EmailServices/SendEmailService";
import numeroDeDestino from "../../helpers/numeroDeDestinoDoTemplate";
import {
  montarComponentes,
  VariaveisManuais
} from "../../helpers/variaveisDeTemplate";
import CampaignChannel from "../../models/CampaignChannel";
import { obterMidiaDoCabecalho } from "./MidiaDoCabecalhoService";
import { midiaDoCardEmCache } from "./MidiaDoCarrosselService";
import PrepararCarrosselService from "../TemplateServices/PrepararCarrosselService";
import { lerCardsDoCarrossel } from "../../helpers/canaisDaCampanha";
import { motivoDaFalhaNoEnvio } from "../../helpers/motivoDaFalhaNoEnvio";
import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import { logger } from "../../utils/logger";

export interface ResultadoDoCanal {
  ok: boolean;
  /** aparece no log e, quando dá, na tela — nunca um código cru */
  motivo?: string;
  /** o wamid, quando o canal devolve um (WhatsApp oficial) */
  messageId?: string;
}

/**
 * O disparo de UM contato, por UM canal de campanha.
 *
 * Mora num serviço e não dentro de `queues.ts` porque aquele arquivo importa
 * o sistema inteiro: uma regra escrita lá não tem como ser exercitada sem
 * subir Redis, Sequelize e socket. O SMS continua no `dispararCampanhaSms` da
 * fila, que já existia e é uma chamada só.
 *
 * **Nenhuma das duas lança.** Quem chama percorre uma lista de milhares: um
 * e-mail inválido no meio não pode derrubar os outros novecentos e noventa e
 * nove. O erro vira `{ ok: false, motivo }`, que o disparador registra.
 */

/**
 * WhatsApp de campanha só sai por TEMPLATE, e isso não é escolha nossa.
 *
 * Campanha de marketing é a loja falando primeiro com quem não escreveu — a
 * janela de 24h está fechada por definição, e fora dela a Meta aceita apenas
 * template aprovado na WABA daquele cliente.
 *
 * ## Cada disparo cria contato e atendimento, e isso é o certo
 *
 * Mandar WhatsApp para mil pessoas cria mil conversas: a resposta delas
 * precisa cair em algum lugar. É o mesmo caminho do botão "Template" do
 * painel (`sendTo`), de propósito — duas formas de mandar template
 * divergiriam justamente no que é silencioso.
 *
 * O que NÃO se copia de lá é o `AssumirTicketAoEnviarTemplateService`: não há
 * pessoa por trás de uma campanha, e assumir jogaria mil cards na aba Equipe
 * de alguém que não fez nada.
 */
export const enviarWhatsappDaCampanha = async ({
  companyId,
  whatsappId,
  numero,
  templateName,
  templateLanguage,
  variaveis,
  canal,
  variaveisDosCards
}: {
  companyId: number;
  whatsappId: number;
  numero: string;
  templateName: string;
  templateLanguage?: string | null;
  /**
   * As variáveis `{{n}}` JÁ RESOLVIDAS para este contato.
   *
   * Chegam prontas de propósito: quem resolve é
   * `resolverVariaveisDaCampanha`, no disparo, que é onde o contato do
   * envio está carregado e onde dá para PULAR quem ficaria com variável
   * vazia — com o motivo escrito no relatório. Resolvendo aqui, o mesmo
   * contato viraria uma recusa da Meta e o relatório diria só 'falhou'.
   */
  variaveis?: VariaveisManuais;
  /**
   * O canal da campanha, para a mídia do cabeçalho. Sem `headerMediaId` ele
   * não muda nada: o template sai só com o corpo, como sempre saiu.
   */
  canal?: CampaignChannel | null;
  /**
   * Carrossel: as variáveis de cada card JÁ RESOLVIDAS para este contato, na
   * ordem dos cards — pelo mesmo motivo de `variaveis`.
   */
  variaveisDosCards?: (VariaveisManuais | undefined)[];
}): Promise<ResultadoDoCanal> => {
  try {
    if (!templateName) {
      return { ok: false, motivo: "canal sem template configurado" };
    }

    const whatsapp = await Whatsapp.findByPk(whatsappId);

    if (!whatsapp || whatsapp.companyId !== companyId) {
      return { ok: false, motivo: "conexão não encontrada nesta empresa" };
    }

    if (!CANAIS_COM_TEMPLATE.includes(whatsapp.channel)) {
      return {
        ok: false,
        motivo: `a conexão ${whatsapp.name} não envia template`
      };
    }

    /*
     * A mesma régua do disparo avulso: número incompleto é RECUSADO em vez de
     * adivinhado. A Meta entrega mesmo sem o DDD e o webhook devolve o número
     * completo, então o contato nasceria duplicado e a conversa racharia em
     * duas — o defeito que custou 137 fusões à mão em 31/08.
     */
    const limpo = numeroDeDestino(numero);

    /*
     * Carrossel: preparado ANTES de criar contato e atendimento, e a falha é
     * deste contato, com o motivo. A mídia de cada card sobe uma vez por
     * conexão (`midiaDoCardEmCache`) e é reaproveitada no resto do público.
     */
    const cardsDoCanal = lerCardsDoCarrossel(canal?.carouselCards);
    let carrossel = null;
    if (cardsDoCanal) {
      try {
        carrossel = await PrepararCarrosselService({
          whatsapp,
          companyId,
          templateName,
          languageCode: templateLanguage || "pt_BR",
          variaveisDoCorpo: variaveis,
          cards: cardsDoCanal.map((c, i) => ({
            mediaAssetId: c.mediaAssetId,
            variaveis: variaveisDosCards?.[i]
          })),
          obterMediaId: (i, arquivo) => midiaDoCardEmCache(whatsapp, arquivo, i)
        });
      } catch (err: any) {
        return {
          ok: false,
          motivo: err?.response ? motivoDaFalhaNoEnvio(err) : err.message
        };
      }
    }

    const contact = await CreateOrUpdateContactService({
      name: limpo,
      number: limpo,
      isGroup: false,
      companyId,
      whatsappId: whatsapp.id
    });

    const ticketBase = await FindOrCreateTicketService(
      contact,
      whatsapp.id,
      0,
      companyId
    );

    const ticket = await ShowTicketService(ticketBase.id, companyId);

    /*
     * A montagem do array de parâmetros tem UMA implementação
     * (`montarComponentesDoCorpo`), a mesma do disparo avulso e da API
     * externa. Uma segunda divergiria justamente na ORDEM, e o cliente
     * receberia o valor certo no lugar errado — sem erro nenhum.
     *
     * Sem variável nenhuma, `components` fica `undefined` e o envio segue
     * como sempre foi: template sem `{{n}}` não leva parâmetro.
     */
    /*
     * A mídia do cabeçalho sobe à Meta antes do envio (uma vez por canal, com
     * cache). Falhar aqui é falha DESTE contato, com o motivo escrito — e o
     * upload acontece fora do sender, então o erro é traduzido à mão: um axios
     * cru viraria "falhou" no relatório sem dizer por quê.
     */
    let cabecalho = null;
    try {
      cabecalho = canal && !carrossel
        ? await obterMidiaDoCabecalho(canal, whatsapp, companyId)
        : null;
    } catch (err: any) {
      return {
        ok: false,
        motivo: err?.response ? motivoDaFalhaNoEnvio(err) : err.message
      };
    }

    const messageId = await EnviarTemplatePeloCanal({
      ticket,
      templateName,
      languageCode: templateLanguage || "pt_BR",
      components: carrossel
        ? carrossel.components
        : montarComponentes({ cabecalho, manualVariables: variaveis }),
      ...(carrossel
        ? { previewBody: carrossel.previewBody, dataJson: carrossel.dataJson }
        : {}),
      // O arquivo do cabeçalho vai para o histórico: sem isto a conversa
      // mostrava só o texto de um template que chegou com a imagem.
      ...(cabecalho?.arquivo
        ? { midiaDoHistorico: { mediaType: cabecalho.tipo, fileName: cabecalho.arquivo } }
        : {}),
      autor: AUTOR_SISTEMA
    });

    return { ok: true, messageId };
  } catch (err: any) {
    return { ok: false, motivo: err.message };
  }
};

/**
 * E-mail de campanha.
 *
 * Passa pelo `SendEmailService` de sempre, que já resolve a conta da empresa
 * (BYOA), o descadastro e o cabeçalho `List-Unsubscribe`. **O rodapé de
 * descadastro fica LIGADO** — o padrão do serviço —, e aqui isso importa mais
 * do que na cobrança: sem ele o único botão que o destinatário tem é o de
 * spam, e essa marcação derruba a entrega do domínio inteiro da loja.
 */
export const enviarEmailDaCampanha = async ({
  companyId,
  email,
  assunto,
  texto,
  campaignId
}: {
  companyId: number;
  email: string;
  assunto: string;
  texto: string;
  campaignId: number;
}): Promise<ResultadoDoCanal> => {
  try {
    const r = await SendEmailService({
      companyId,
      para: email,
      assunto,
      texto,
      origem: `campanha-${campaignId}`
    });

    if (r.ok) return { ok: true };

    return { ok: false, motivo: r.detalhe || r.motivo || "recusado" };
  } catch (err: any) {
    logger.error(`[campanha] erro inesperado no e-mail: ${err.message}`);
    return { ok: false, motivo: err.message };
  }
};
