import axios from "axios";
import { logger } from "../../utils/logger";

/**
 * O que fala com a API do Google Ads. Só transporte — as regras de quando
 * enviar ficam no `SendTicketGoogleConversionService`.
 *
 * ## O que falta na Meta para isto funcionar de verdade
 *
 * NADA aqui foi exercitado contra a API real: exige um **developer token com
 * acesso Basic**, que passa por aprovação do Google, e ele não existe ainda.
 * O código está escrito, tipado e testado contra o formato documentado — mas
 * "compila e tem teste" não é "funciona". A primeira conexão real vai
 * encontrar coisa para ajustar, e o lugar de procurar é aqui.
 */

const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";

/**
 * A versão da API vai numa variável porque o Google **aposenta versões a cada
 * ~3 meses** e uma chamada para versão morta responde 404 — que lê como
 * "endpoint errado" e manda quem for investigar para o lugar errado.
 */
const VERSAO = process.env.GOOGLE_ADS_API_VERSION || "v18";

const BASE = `https://googleads.googleapis.com/${VERSAO}`;

export const googleAdsConfigurado = (): boolean =>
  Boolean(
    process.env.GOOGLE_ADS_DEVELOPER_TOKEN &&
      process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET
  );

/**
 * Troca o refresh token por um token de acesso.
 *
 * Não guardamos o de acesso: ele vale 1h e a conversão é um evento raro (uma
 * por venda fechada). Guardar exigiria uma coluna e uma margem de expiração
 * para economizar uma chamada que acontece poucas vezes por dia.
 */
export const obterAccessToken = async (
  refreshToken: string
): Promise<string> => {
  const { data } = await axios.post(
    OAUTH_TOKEN_URL,
    new URLSearchParams({
      client_id: String(process.env.GOOGLE_CLIENT_ID),
      client_secret: String(process.env.GOOGLE_CLIENT_SECRET),
      refresh_token: refreshToken,
      grant_type: "refresh_token"
    }).toString(),
    { headers: { "Content-Type": "application/x-www-form-urlencoded" } }
  );

  if (!data?.access_token) throw new Error("Google não devolveu access_token");
  return data.access_token;
};

const cabecalhos = (accessToken: string, loginCustomerId?: string | null) => {
  const h: any = {
    Authorization: `Bearer ${accessToken}`,
    "developer-token": String(process.env.GOOGLE_ADS_DEVELOPER_TOKEN),
    "Content-Type": "application/json"
  };

  // Conta dentro de uma gerenciadora (MCC) responde PERMISSION_DENIED sem
  // este cabeçalho, mesmo com o token certo — e a mensagem de erro não diz
  // que é isso.
  if (loginCustomerId) h["login-customer-id"] = soDigitos(loginCustomerId);

  return h;
};

/**
 * O Google mostra a conta como "123-456-7890" e a API **recusa o hífen**.
 * Quem copia do painel cola com hífen, então limpar aqui é o que evita um erro
 * que parece "conta não existe".
 */
export const soDigitos = (valor?: string | null): string =>
  String(valor || "").replace(/\D/g, "");

/** As contas que o refresh token enxerga. */
export const listarContas = async (
  accessToken: string
): Promise<string[]> => {
  const { data } = await axios.get(
    `${BASE}/customers:listAccessibleCustomers`,
    { headers: cabecalhos(accessToken) }
  );

  // Vêm como "customers/1234567890".
  return (data?.resourceNames || []).map((r: string) => r.split("/").pop());
};

export interface AcaoDeConversao {
  id: string;
  name: string;
  status: string;
  type: string;
}

/**
 * As ações de conversão da conta, para o admin escolher qual recebe o evento.
 *
 * Filtra por `type = UPLOAD_CLICKS`: é o único tipo que aceita importação
 * offline por `gclid`. Oferecer as outras deixaria escolher uma que recusa
 * todo envio — e o erro só apareceria na primeira venda fechada, longe de
 * quem escolheu.
 */
export const listarAcoesDeConversao = async (
  accessToken: string,
  customerId: string,
  loginCustomerId?: string | null
): Promise<AcaoDeConversao[]> => {
  const query = `
    SELECT conversion_action.id,
           conversion_action.name,
           conversion_action.status,
           conversion_action.type
      FROM conversion_action
     WHERE conversion_action.type = 'UPLOAD_CLICKS'
       AND conversion_action.status != 'REMOVED'
     ORDER BY conversion_action.name
  `;

  const { data } = await axios.post(
    `${BASE}/customers/${soDigitos(customerId)}/googleAds:search`,
    { query },
    { headers: cabecalhos(accessToken, loginCustomerId) }
  );

  return (data?.results || []).map((r: any) => ({
    id: String(r.conversionAction?.id),
    name: r.conversionAction?.name,
    status: r.conversionAction?.status,
    type: r.conversionAction?.type
  }));
};

/**
 * O formato de data que o Google Ads exige, e ele NÃO é ISO 8601.
 *
 * A API quer `yyyy-MM-dd HH:mm:ss+HH:mm` — espaço no lugar do "T" e o fuso
 * sempre explícito, nunca "Z". Mandar `toISOString()`, que é o reflexo
 * natural, responde um erro de validação genérico que não diz qual campo
 * está errado.
 */
export const dataParaGoogleAds = (quando: Date): string => {
  const d = new Date(quando);
  const p = (n: number) => String(n).padStart(2, "0");

  // Enviamos sempre em UTC com o deslocamento escrito como "+00:00" — assim a
  // conta não depende do fuso do servidor, que muda de máquina para máquina.
  return (
    `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ` +
    `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}+00:00`
  );
};

export interface EnvioDeConversao {
  accessToken: string;
  customerId: string;
  loginCustomerId?: string | null;
  conversionActionId: string;
  gclid: string;
  valor: number;
  moeda: string;
  quando: Date;
  /** Id do pedido, para o Google deduplicar do lado dele também. */
  orderId: string;
}

/**
 * Envia a conversão.
 *
 * `partialFailure: true` é obrigatório aqui: sem ele, um único `gclid` que o
 * Google não reconhece derruba a requisição inteira com erro genérico. Com
 * ele, a resposta traz `partialFailureError` dizendo qual falhou e por quê —
 * e é isso que a tela precisa mostrar.
 */
export const enviarConversao = async ({
  accessToken,
  customerId,
  loginCustomerId,
  conversionActionId,
  gclid,
  valor,
  moeda,
  quando,
  orderId
}: EnvioDeConversao): Promise<{ ok: boolean; erro?: string }> => {
  const cid = soDigitos(customerId);

  const corpo = {
    conversions: [
      {
        gclid,
        conversionAction: `customers/${cid}/conversionActions/${conversionActionId}`,
        conversionDateTime: dataParaGoogleAds(quando),
        conversionValue: Number(valor),
        currencyCode: moeda || "BRL",
        // O Google deduplica por (ação de conversão, orderId). É uma SEGUNDA
        // rede de proteção — a nossa continua sendo o `conversionSentAt`,
        // porque não dá para depender de comportamento de terceiro para não
        // contar a mesma venda duas vezes.
        orderId
      }
    ],
    partialFailure: true
  };

  const { data } = await axios.post(
    `${BASE}/customers/${cid}:uploadClickConversions`,
    corpo,
    { headers: cabecalhos(accessToken, loginCustomerId) }
  );

  // HTTP 200 NÃO quer dizer aceito: com `partialFailure`, a recusa vem no
  // corpo. Tratar 200 como sucesso marcaria como enviada uma conversão que o
  // Google descartou — o mesmo erro que a Comtele já ensinou no SMS.
  if (data?.partialFailureError) {
    return { ok: false, erro: explicarErroDoGoogle(data.partialFailureError) };
  }

  if (!data?.results?.length) {
    return { ok: false, erro: "o Google aceitou a chamada e não confirmou nenhuma conversão" };
  }

  return { ok: true };
};

/**
 * A recusa do Google em português, quando dá para reconhecê-la.
 *
 * Motivo desconhecido volta com o texto original em inglês, nunca uma frase
 * inventada — a mesma régua do `motivoDaFalhaNoEnvio`.
 */
export const explicarErroDoGoogle = (erro: any): string => {
  const bruto = JSON.stringify(erro || {});

  if (bruto.includes("CLICK_NOT_FOUND")) {
    return "o Google não reconheceu este clique (gclid). Ele pode ser de outra conta de anúncios, ou o clique tem mais de 90 dias.";
  }
  if (bruto.includes("EXPIRED_CLICK") || bruto.includes("TOO_RECENT_CLICK")) {
    return "o clique está fora da janela que o Google aceita (90 dias, e algumas horas de espera após o clique).";
  }
  if (bruto.includes("CONVERSION_PRECEDES_CLICK")) {
    return "a data da venda é anterior à do clique.";
  }
  if (bruto.includes("INVALID_CONVERSION_ACTION") || bruto.includes("NO_CONVERSION_ACTION_FOUND")) {
    return "a ação de conversão escolhida não existe nesta conta. Reconecte e escolha de novo.";
  }
  if (bruto.includes("CUSTOMER_NOT_ENABLED")) {
    return "a conta de anúncios não está ativa no Google Ads.";
  }
  if (bruto.includes("DEVELOPER_TOKEN_NOT_APPROVED")) {
    return "o developer token ainda não tem acesso Basic aprovado pelo Google — nenhuma conversão sai até isso sair.";
  }
  if (bruto.includes("PERMISSION_DENIED")) {
    return "sem permissão nesta conta. Se ela está dentro de uma gerenciadora (MCC), informe o id da gerenciadora.";
  }

  const mensagem =
    erro?.message ||
    erro?.errors?.[0]?.message ||
    erro?.error?.message ||
    "";

  return mensagem || "o Google recusou a conversão e não explicou o motivo.";
};

/** O erro de uma chamada HTTP que nem chegou a responder 200. */
export const explicarFalhaHttp = (err: any): string => {
  const dados = err?.response?.data;
  if (dados) return explicarErroDoGoogle(dados.error || dados);

  logger.error(`[google-ads] falha sem resposta HTTP: ${err}`);
  return "não foi possível falar com o Google Ads.";
};
