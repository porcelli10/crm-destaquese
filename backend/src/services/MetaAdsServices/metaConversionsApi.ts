import axios from "axios";
import { logger } from "../../utils/logger";

const GRAPH_BASE = "https://graph.facebook.com";

const version = (): string => process.env.FACEBOOK_GRAPH_VERSION || "v21.0";

export interface ConversionEvent {
  /** "Purchase", "LeadSubmitted", ... — ver doc de Business Messaging */
  eventName: string;
  /** id do clique no anúncio, vindo do referral da primeira mensagem */
  ctwaClid: string;
  wabaId: string;
  value?: number;
  currency?: string;
  /** identificador nosso, para cruzar o que foi enviado com o que a Meta viu */
  eventId?: string;
  /** segundos desde a época; padrão = agora */
  eventTime?: number;
  /**
   * Código de teste do Gerenciador de Eventos. Com ele o evento só aparece na
   * aba "Eventos de teste" e NÃO entra na otimização — é como o botão Testar
   * prova o caminho inteiro sem sujar a campanha.
   */
  testEventCode?: string;
}

const descreverErro = (err: any): string => {
  const meta = err?.response?.data?.error;
  if (!meta) return String(err?.message || err);

  const code = meta.code;
  const sub = meta.error_subcode;

  // Os dois casos que realmente acontecem, traduzidos: o resto vai cru.
  if (code === 190) {
    return "token da Meta inválido ou revogado — reconecte a integração de Anúncios";
  }
  if (code === 200 || code === 10 || code === 3) {
    return (
      "o token não tem permissão para eventos de conversão " +
      "(whatsapp_business_management + whatsapp_business_manage_events) " +
      "ou não enxerga esta WABA"
    );
  }

  // A Meta põe a explicação útil em error_user_title/error_user_msg; o
  // `message` costuma ser só "Invalid parameter". Sem isso o 100/2804132
  // ficou semanas na tela sem dizer o que estava errado.
  const detalhe = [meta.error_user_title, meta.error_user_msg]
    .filter(Boolean)
    .join(": ");

  return `${meta.message || "erro da Meta"}${detalhe ? ` — ${detalhe}` : ""} (code ${code}${
    sub ? `/${sub}` : ""
  })`;
};

/**
 * Descobre o dataset da WABA, criando se ainda não existir.
 *
 * O dataset é o contêiner de eventos da conta de WhatsApp: é para ele que a
 * Conversions API de Business Messaging aponta, não para o pixel do site nem
 * para a conta de anúncios. Existe um por WABA e não muda — quem chama guarda
 * o id e não repete esta consulta.
 */
export const obterOuCriarDataset = async (
  wabaId: string,
  accessToken: string
): Promise<string> => {
  const url = `${GRAPH_BASE}/${version()}/${wabaId}/dataset`;

  try {
    const { data } = await axios.get(url, {
      params: { access_token: accessToken },
      timeout: 30000
    });
    const existente = data?.data?.[0]?.id;
    if (existente) return String(existente);
  } catch (err) {
    // Não desiste no GET: a criação abaixo dá a mensagem de erro que importa.
    logger.warn(
      `[meta-capi] GET dataset da WABA ${wabaId} falhou: ${descreverErro(err)}`
    );
  }

  const { data } = await axios.post(
    url,
    {},
    { params: { access_token: accessToken }, timeout: 30000 }
  );

  const id = data?.id || data?.dataset_id;
  if (!id) {
    throw new Error("a Meta não devolveu o id do dataset");
  }

  logger.info(`[meta-capi] dataset ${id} criado para a WABA ${wabaId}`);
  return String(id);
};

/**
 * Manda um evento de conversão para o dataset.
 *
 * `action_source: "business_messaging"` + `messaging_channel: "whatsapp"` é o
 * que diz à Meta que a venda veio de uma conversa, e o `ctwa_clid` é o que a
 * amarra ao clique no anúncio. Sem esse par, o evento entra sem atribuição e
 * não otimiza campanha nenhuma.
 */
export const enviarEvento = async (
  datasetId: string,
  accessToken: string,
  evento: ConversionEvent
): Promise<any> => {
  const payload: any = {
    data: [
      {
        event_name: evento.eventName,
        event_time: evento.eventTime || Math.floor(Date.now() / 1000),
        action_source: "business_messaging",
        messaging_channel: "whatsapp",
        ...(evento.eventId ? { event_id: evento.eventId } : {}),
        user_data: {
          whatsapp_business_account_id: evento.wabaId,
          // NÃO hasheie o ctwa_clid — a doc da Meta é explícita.
          ctwa_clid: evento.ctwaClid
        },
        ...(evento.value && evento.value > 0
          ? {
              custom_data: {
                currency: evento.currency || "BRL",
                value: evento.value
              }
            }
          : {})
      }
    ],
    partner_agent: "destaque-se-crm",
    ...(evento.testEventCode ? { test_event_code: evento.testEventCode } : {})
  };

  const { data } = await axios.post(
    `${GRAPH_BASE}/${version()}/${datasetId}/events`,
    payload,
    { params: { access_token: accessToken }, timeout: 30000 }
  );

  return data;
};

export const explicarErro = descreverErro;
