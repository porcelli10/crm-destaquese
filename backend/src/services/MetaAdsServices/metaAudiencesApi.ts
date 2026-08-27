import axios from "axios";
import { logger } from "../../utils/logger";

const GRAPH_BASE = "https://graph.facebook.com";

const version = (): string => process.env.FACEBOOK_GRAPH_VERSION || "v21.0";

export interface PublicoDaMeta {
  id: string;
  name: string;
  subtype?: string;
  /** A Meta arredonda de propósito, e abaixo de ~100 ela nem entrega. */
  approximate_count_lower_bound?: number;
}

/**
 * Traduz a recusa da Meta numa frase que diz o que fazer.
 *
 * Os três casos abaixo são os que realmente acontecem aqui, e cada um pede uma
 * ação diferente de quem lê. O resto vai cru, em inglês: mensagem específica da
 * Meta é melhor do que uma frase nossa inventada.
 */
export const motivoDoErroDePublico = (err: any): string => {
  const meta = err?.response?.data?.error;
  if (!meta) return String(err?.message || err);

  if (meta.code === 190) {
    return "token da Meta inválido ou revogado — reconecte a integração de Anúncios";
  }

  if (meta.code === 200 || meta.code === 10 || meta.code === 3) {
    return (
      "o token não tem permissão para públicos personalizados " +
      "(falta `ads_management` na configuração de login de Anúncios)"
    );
  }

  // 2654 é a recusa por Termos de Uso não aceitos, e ela NÃO se resolve no
  // código: alguém precisa aceitar no Gerenciador de Anúncios da conta.
  if (meta.code === 2654 || /terms of service/i.test(meta.message || "")) {
    return (
      "a conta de anúncios não aceitou os Termos de Públicos Personalizados — " +
      "aceite em Gerenciador de Anúncios › Públicos"
    );
  }

  return meta.message || String(err?.message || err);
};

export const listarPublicos = async (
  accessToken: string,
  adAccountId: string
): Promise<PublicoDaMeta[]> => {
  const conta = adAccountId.startsWith("act_") ? adAccountId : `act_${adAccountId}`;

  const { data } = await axios.get(
    `${GRAPH_BASE}/${version()}/${conta}/customaudiences`,
    {
      params: {
        fields: "id,name,subtype,approximate_count_lower_bound",
        limit: 200
      },
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: 15000
    }
  );

  return data?.data || [];
};

/**
 * Acrescenta gente a um público que JÁ EXISTE.
 *
 * O CRM não cria público: quem organiza a conta de anúncios é o marketing, no
 * Gerenciador de Públicos, e criar por aqui espalharia públicos órfãos numa
 * conta que não é nossa. Escolher da lista é uma decisão; criar é uma bagunça
 * que ninguém pediu.
 *
 * `data` já vem HASHEADO de `helpers/publicoDaMeta` — este arquivo não vê dado
 * em claro em momento nenhum.
 */
export const adicionarAoPublico = async (
  accessToken: string,
  audienceId: string,
  payload: { schema: string[]; data: string[][] }
): Promise<{ recebidos: number; sessionId?: string }> => {
  if (!payload.data.length) return { recebidos: 0 };

  const { data } = await axios.post(
    `${GRAPH_BASE}/${version()}/${audienceId}/users`,
    // A Meta espera o `payload` como JSON dentro de um campo de formulário, e
    // não como corpo JSON — mandar como corpo devolve "param payload must be
    // a valid JSON object", que lê como erro de conteúdo e não de formato.
    new URLSearchParams({ payload: JSON.stringify(payload) }),
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      timeout: 20000
    }
  );

  logger.info(
    `[meta] público ${audienceId}: ${payload.data.length} enviado(s), resposta ${JSON.stringify(
      data
    )}`
  );

  return {
    recebidos: Number(data?.num_received ?? payload.data.length),
    sessionId: data?.session_id
  };
};
