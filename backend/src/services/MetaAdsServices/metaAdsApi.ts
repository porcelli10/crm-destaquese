import axios from "axios";
import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";

const GRAPH_BASE = "https://graph.facebook.com";

// Mesma variável que o Embedded Signup do WhatsApp já usa — um app só para
// tudo que é Meta neste projeto.
const version = (): string => process.env.FACEBOOK_GRAPH_VERSION || "v21.0";

export interface MetaAccountInfo {
  adAccountId: string;
  name: string;
  currency: string;
  status: number | null;
}

export interface MetaTokenInfo {
  metaUserId: string | null;
  expiresAt: Date | null;
  accounts: MetaAccountInfo[];
  /** permissões que a Meta diz que o token tem (debug_token) */
  scopes: string[];
}

/**
 * Permissões sem as quais a devolução da venda à Meta não acontece.
 *
 * `whatsapp_business_manage_events` é a que costuma faltar: ela não vem nas
 * configurações de login antigas, e sem ela a conexão parece perfeita — lista
 * contas, salva, some do caminho — e só falha no primeiro fechamento.
 */
export const ESCOPOS_DE_CONVERSAO = [
  "whatsapp_business_management",
  "whatsapp_business_manage_events"
];

export interface DiagnosticoConversao {
  ready: boolean;
  missing: string[];
  /** false quando a Meta não devolveu escopos (sem app secret configurado) */
  known: boolean;
}

/**
 * O que falta neste token para enviar conversões.
 *
 * Sem lista de escopos não afirmamos que está tudo bem: `known: false` deixa a
 * tela dizer "não deu para conferir" em vez de prometer o que não sabe.
 */
export const diagnosticarConversao = (
  scopes: string[] | null | undefined
): DiagnosticoConversao => {
  if (!scopes || !scopes.length) {
    return { ready: false, missing: ESCOPOS_DE_CONVERSAO, known: false };
  }

  const missing = ESCOPOS_DE_CONVERSAO.filter(s => !scopes.includes(s));

  return { ready: missing.length === 0, missing, known: true };
};

/**
 * Traduz o erro da Meta para algo que o usuário consiga agir.
 *
 * O erro cru ("(#200) Provide valid app ID") não diz o que fazer. Estes três
 * casos cobrem quase tudo que aparece ao colar um token à mão.
 */
const traduzErro = (err: any): AppError => {
  const meta = err?.response?.data?.error;
  const code = meta?.code;
  const sub = meta?.error_subcode;

  if (code === 190 && sub === 463) {
    return new AppError(
      "O token expirou. Gere um novo no Business Manager da Meta.",
      400
    );
  }
  if (code === 190) {
    return new AppError(
      "Token inválido ou revogado. Confira se copiou o token inteiro.",
      400
    );
  }
  if (code === 200 || code === 10 || code === 803) {
    return new AppError(
      "O token não tem permissão de leitura de anúncios (ads_read). Gere um token com essa permissão.",
      400
    );
  }

  logger.error(`Meta Ads: erro não mapeado: ${JSON.stringify(meta || err?.message)}`);
  return new AppError(
    meta?.message || "Não foi possível falar com a Meta. Tente de novo.",
    400
  );
};

/**
 * Troca o authorization code do Login do Facebook para Empresas por um token.
 *
 * Mesmo mecanismo que o Embedded Signup do WhatsApp já usa (`response_type:
 * "code"` no FB.login) — e o mesmo app. Muda só quais permissões a
 * configuração de login pede: aqui `ads_read` e `business_management`.
 */
export const trocarCodigoPorToken = async (code: string): Promise<string> => {
  const appId = process.env.FACEBOOK_APP_ID;
  const appSecret = process.env.FACEBOOK_APP_SECRET;

  if (!appId || !appSecret) {
    throw new AppError(
      "Integração com a Meta não configurada: defina FACEBOOK_APP_ID e FACEBOOK_APP_SECRET no backend.",
      500
    );
  }

  try {
    const { data } = await axios.get(
      `${GRAPH_BASE}/${version()}/oauth/access_token`,
      {
        params: { client_id: appId, client_secret: appSecret, code },
        timeout: 30000
      }
    );

    if (!data?.access_token) {
      throw new AppError(
        "A Meta não devolveu um token. Tente autorizar novamente.",
        400
      );
    }

    return data.access_token;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw traduzErro(err);
  }
};

/**
 * Valida o token e devolve quais contas de anúncios ele enxerga.
 *
 * É o primeiro passo de qualquer conexão: sem isto, guardaríamos um token que
 * só falharia semanas depois, na hora de buscar o gasto — longe da causa e
 * sem ninguém olhando.
 */
export const inspecionarToken = async (
  accessToken: string
): Promise<MetaTokenInfo> => {
  const v = version();

  let metaUserId: string | null = null;
  let expiresAt: Date | null = null;
  let scopes: string[] = [];

  // `debug_token` precisa do app token (id|secret). Sem o secret configurado
  // seguimos sem a validade — é informação auxiliar, não bloqueia a conexão.
  const appId = process.env.FACEBOOK_APP_ID;
  const appSecret = process.env.FACEBOOK_APP_SECRET;

  if (appId && appSecret) {
    try {
      const { data } = await axios.get(`${GRAPH_BASE}/${v}/debug_token`, {
        params: {
          input_token: accessToken,
          access_token: `${appId}|${appSecret}`
        }
      });
      const info = data?.data;
      metaUserId = info?.user_id ? String(info.user_id) : null;
      // `expires_at` 0 = não vence (token de usuário de sistema).
      if (info?.expires_at) {
        expiresAt = new Date(Number(info.expires_at) * 1000);
      }
      scopes = Array.isArray(info?.scopes) ? info.scopes : [];
    } catch (err) {
      logger.warn(
        `Meta Ads: debug_token falhou (seguindo sem validade): ${err}`
      );
    }
  }

  try {
    const { data } = await axios.get(`${GRAPH_BASE}/${v}/me/adaccounts`, {
      params: {
        access_token: accessToken,
        fields: "account_id,name,currency,account_status",
        limit: 200
      }
    });

    const accounts: MetaAccountInfo[] = (data?.data || []).map((a: any) => ({
      // A Meta devolve `account_id` sem o prefixo e `id` com ele. Guardamos
      // sempre com o prefixo, que é o formato aceito nos endpoints.
      adAccountId: a.id || `act_${a.account_id}`,
      name: a.name || "",
      currency: a.currency || "",
      status: typeof a.account_status === "number" ? a.account_status : null
    }));

    return { metaUserId, expiresAt, accounts, scopes };
  } catch (err) {
    throw traduzErro(err);
  }
};
