import axios from "axios";
import { logger } from "../../utils/logger";

/**
 * Serviço do Embedded Signup da Meta (Facebook Login for Business).
 *
 * Fluxo: o frontend abre o popup do Facebook (FB.login com o config_id) e
 * recebe um `code` (authorization code) + as infos da sessão (waba_id e
 * phone_number_id). Esses dados chegam aqui; trocamos o code por um token de
 * acesso do negócio e inscrevemos nosso app na WABA do cliente (para receber
 * os webhooks).
 *
 * O número NÃO é registrado aqui — ver `RegistrarNumeroNaNuvemService`.
 *
 * Pré-requisitos no `.env` (raiz):
 *   FACEBOOK_APP_ID        — App ID do app na Meta
 *   FACEBOOK_APP_SECRET    — App Secret (sensível, só backend)
 *   FACEBOOK_GRAPH_VERSION — versão da Graph API (ex: v21.0)
 */

const GRAPH_BASE = "https://graph.facebook.com";

const getVersion = (): string =>
  process.env.FACEBOOK_GRAPH_VERSION || "v21.0";

const getAppId = (): string => process.env.FACEBOOK_APP_ID || "";

const getAppSecret = (): string => process.env.FACEBOOK_APP_SECRET || "";

export interface EmbeddedSignupResult {
  officialWabaId: string;
  officialPhoneNumberId: string;
  officialAccessToken: string;
  officialApiVersion: string;
  /** nome sugerido para a conexão: o NÚMERO conectado (identifica a conexão
   *  na hora; o verified_name é o nome da empresa e se repete entre conexões) */
  suggestedName: string;
  /** número de telefone legível, quando disponível */
  displayPhoneNumber: string | null;
  /** true quando o número segue ativo também no app WhatsApp Business */
  officialCoexistence: boolean;
}

/**
 * Troca o authorization code do Embedded Signup por um token de acesso do
 * negócio. Esse token é usado para falar com a WABA do cliente.
 */
const exchangeCodeForToken = async (code: string): Promise<string> => {
  const version = getVersion();
  const { data } = await axios.get(
    `${GRAPH_BASE}/${version}/oauth/access_token`,
    {
      params: {
        client_id: getAppId(),
        client_secret: getAppSecret(),
        code
      },
      timeout: 30000
    }
  );

  const token = data?.access_token;
  if (!token) {
    throw new Error("Falha ao obter o token de acesso (resposta sem access_token)");
  }
  return token;
};

/**
 * Inscreve nosso app na WABA do cliente, para que os webhooks (mensagens,
 * status) dessa conta passem a chegar no nosso endpoint /webhooks.
 */
const subscribeAppToWaba = async (
  wabaId: string,
  token: string
): Promise<void> => {
  const version = getVersion();
  await axios.post(
    `${GRAPH_BASE}/${version}/${wabaId}/subscribed_apps`,
    {},
    {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 30000
    }
  );
};

/**
 * Busca o número de telefone legível e o nome verificado para sugerir um nome
 * de conexão amigável.
 */
const fetchPhoneInfo = async (
  phoneNumberId: string,
  token: string
): Promise<{ displayPhoneNumber: string | null; verifiedName: string | null }> => {
  const version = getVersion();
  try {
    const { data } = await axios.get(
      `${GRAPH_BASE}/${version}/${phoneNumberId}`,
      {
        params: { fields: "display_phone_number,verified_name" },
        headers: { Authorization: `Bearer ${token}` },
        timeout: 15000
      }
    );
    return {
      displayPhoneNumber: data?.display_phone_number || null,
      verifiedName: data?.verified_name || null
    };
  } catch {
    return { displayPhoneNumber: null, verifiedName: null };
  }
};

/**
 * Orquestra o onboarding completo a partir dos dados do Embedded Signup.
 */
const EmbeddedSignupService = async (
  code: string,
  wabaId: string,
  phoneNumberId: string,
  coexistence = true
): Promise<EmbeddedSignupResult> => {
  if (!getAppId() || !getAppSecret()) {
    throw new Error(
      "Embedded Signup não configurado: defina FACEBOOK_APP_ID e FACEBOOK_APP_SECRET no .env do backend."
    );
  }

  const token = await exchangeCodeForToken(code);

  // Inscreve o app na WABA (sem isso, não recebemos webhooks dessa conta).
  await subscribeAppToWaba(wabaId, token);

  /*
   * O Embedded Signup NUNCA registra o número.
   *
   * `POST /{phone-number-id}/register` num número em Coexistência desconecta o
   * app WhatsApp Business do celular do cliente, e não tem desfazer. Até
   * 2026-09-02 o registro era automático quando a Meta devolvia o evento
   * `FINISH` — régua correta, e mesmo assim aposentada: a Meta deprecia o
   * Embedded Signup v2/v3 em 15/10/2026 e diz que o featureType de coexistência
   * passa a "default to the standard embedded signup flow". Ou seja, o evento
   * voltaria `FINISH` para todo mundo e cada conexão nova mataria o WhatsApp do
   * celular do cliente, calada.
   *
   * Quem precisa registrar (número novo, fora do app WhatsApp Business) usa
   * `POST /whatsapp/:id/register-cloud`, com o aviso vermelho na frente. Ver
   * `RegistrarNumeroNaNuvemService`.
   */

  const { displayPhoneNumber, verifiedName } = await fetchPhoneInfo(
    phoneNumberId,
    token
  );

  // O nome da conexão é o número, não o nome da empresa: uma empresa com dois
  // números ficava com duas conexões de mesmo nome e ninguém sabia qual era
  // qual. O verified_name só entra se a Meta não devolver o número.
  const suggestedName =
    displayPhoneNumber || verifiedName || `Oficial ${phoneNumberId}`;

  logger.info(
    `EmbeddedSignup concluído: waba=${wabaId} phone=${phoneNumberId} (${
      displayPhoneNumber || "?"
    })${coexistence ? " [Coexistência]" : ""}`
  );

  return {
    officialWabaId: wabaId,
    officialPhoneNumberId: phoneNumberId,
    officialAccessToken: token,
    officialApiVersion: getVersion(),
    suggestedName,
    displayPhoneNumber,
    officialCoexistence: coexistence
  };
};

export default EmbeddedSignupService;
