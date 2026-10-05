import axios from "axios";
import { randomBytes } from "crypto";
import { sign, verify } from "jsonwebtoken";
import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import authConfig from "../../config/auth";
import Whatsapp from "../../models/Whatsapp";
import { cacheLayer } from "../../libs/cache";
import { logger } from "../../utils/logger";
import { origemPermitida } from "../InstagramServices/InstagramConnectService";
import {
  GRAPH_BASE,
  getMessengerApiVersion,
  subscribePage
} from "./messengerApi";

/**
 * Conexão de uma Página do Facebook ao Messenger.
 *
 * Fluxo de redirecionamento comum (sem `FB.login` e sem SDK JS), o mesmo
 * desenho do Instagram e da Agenda do Google: o popup vai ao Facebook, o
 * Facebook devolve o `code` ao BACKEND (rota pública de callback) e os tokens
 * ficam no servidor — nunca passam pelo navegador.
 *
 * Diferença para o Instagram: o login devolve uma lista de PÁGINAS, e o admin
 * escolhe uma. A lista (com os tokens) fica no Redis atrás de um handle de uso
 * único; para o navegador volta só `{ id, name }`.
 *
 * Credenciais: as do app do Facebook (`FACEBOOK_APP_ID` / `FACEBOOK_APP_SECRET`,
 * as mesmas do WhatsApp). O que é novo é o `MESSENGER_REDIRECT_URI`, que
 * precisa estar cadastrado em Facebook Login → "Valid OAuth redirect URIs".
 *
 * `MESSENGER_CONFIG_ID` é opcional: apps no modo "Facebook Login for Business"
 * não aceitam `scope` e exigem uma configuração de login. Mexa SEMPRE numa
 * configuração própria do Messenger — a do WhatsApp está amarrada ao
 * `whatsapp_business_app_onboarding` e uma permissão sem Advanced Access nela
 * trava quem não tem papel no app.
 */

const SCOPES = ["pages_show_list", "pages_messaging", "pages_manage_metadata"];
const PURPOSE = "messenger-oauth";
const PENDENTE_TTL_SEGUNDOS = 15 * 60;

const getAppId = (): string => process.env.FACEBOOK_APP_ID || "";
const getAppSecret = (): string => process.env.FACEBOOK_APP_SECRET || "";
const getRedirectUri = (): string => process.env.MESSENGER_REDIRECT_URI || "";
const getConfigId = (): string => process.env.MESSENGER_CONFIG_ID || "";

export const credenciaisConfiguradas = (): boolean =>
  Boolean(getAppId() && getAppSecret() && getRedirectUri());

const exigirConfiguracao = (): void => {
  if (!credenciaisConfiguradas()) {
    throw new AppError(
      "Conexão do Messenger não configurada: defina FACEBOOK_APP_ID, FACEBOOK_APP_SECRET e MESSENGER_REDIRECT_URI no backend.",
      400
    );
  }
};

const assinarState = (
  companyId: number,
  userId: number,
  origem?: string | null
): string =>
  sign(
    { companyId, userId, purpose: PURPOSE, ...(origem ? { origem } : {}) },
    authConfig.secret,
    { expiresIn: "10m" }
  );

/** Valida o `state` do callback. Outro `purpose` (ex.: o do Instagram) é recusado. */
export const lerState = (
  state: string
): { companyId: number; origem: string | null } => {
  try {
    const payload = verify(state, authConfig.secret) as any;
    if (payload?.purpose !== PURPOSE || !payload?.companyId) {
      throw new Error("state fora de propósito");
    }
    return {
      companyId: Number(payload.companyId),
      origem: origemPermitida(payload.origem)
    };
  } catch {
    throw new AppError(
      "A autorização expirou ou é inválida. Tente conectar novamente.",
      400
    );
  }
};

export const UrlDeAutorizacaoService = (
  companyId: number,
  userId: number,
  origem?: string | null
): string => {
  exigirConfiguracao();

  const destino = origemPermitida(origem);
  if (origem && !destino) {
    throw new AppError(`Origem não permitida para o Messenger: ${origem}`, 400);
  }

  const params = new URLSearchParams({
    client_id: getAppId(),
    redirect_uri: getRedirectUri(),
    response_type: "code",
    state: assinarState(companyId, userId, destino)
  });

  if (getConfigId()) {
    params.set("config_id", getConfigId());
    params.set("override_default_response_type", "true");
  } else {
    params.set("scope", SCOPES.join(","));
  }

  return `https://www.facebook.com/${getMessengerApiVersion()}/dialog/oauth?${params.toString()}`;
};

const detalhe = (err: any): string => {
  const meta = err?.response?.data?.error;
  return meta
    ? `#${meta.code}${meta.error_subcode ? `/${meta.error_subcode}` : ""} ${meta.message}`
    : err?.message || String(err);
};

export interface PaginaDoLogin {
  id: string;
  name: string;
}

export interface PaginasAutorizadas {
  handle: string;
  pages: PaginaDoLogin[];
}

const chavePendente = (companyId: number, handle: string): string =>
  `messenger:pending:${companyId}:${handle}`;

/**
 * Troca o `code` por token de usuário de LONGA duração e lista as Páginas.
 *
 * O token de Página obtido de um token de usuário de longa duração não expira,
 * e por isso não há job de renovação como no Instagram.
 */
export const ConectarMessengerService = async (
  companyId: number,
  code: string
): Promise<PaginasAutorizadas> => {
  exigirConfiguracao();
  const base = `${GRAPH_BASE}/${getMessengerApiVersion()}`;

  let curto: string;
  try {
    const { data } = await axios.get(`${base}/oauth/access_token`, {
      params: {
        client_id: getAppId(),
        client_secret: getAppSecret(),
        redirect_uri: getRedirectUri(),
        code
      },
      timeout: 30000
    });
    curto = data?.access_token;
  } catch (err) {
    logger.error(`Messenger [troca do code]: ${detalhe(err)}`);
    throw err;
  }
  if (!curto) {
    throw new AppError("O Facebook não devolveu o token de acesso.", 400);
  }

  let longo = curto;
  try {
    const { data } = await axios.get(`${base}/oauth/access_token`, {
      params: {
        grant_type: "fb_exchange_token",
        client_id: getAppId(),
        client_secret: getAppSecret(),
        fb_exchange_token: curto
      },
      timeout: 30000
    });
    longo = data?.access_token || curto;
  } catch (err) {
    // Sem o token longo, o da Página nasceria de um de ~1h e morreria junto.
    logger.error(`Messenger [token longo]: ${detalhe(err)}`);
    throw new AppError(
      "Não foi possível obter a autorização de longa duração. Tente conectar novamente.",
      400
    );
  }

  let paginas: any[] = [];
  try {
    const { data } = await axios.get(`${base}/me/accounts`, {
      params: { fields: "id,name,access_token,tasks", limit: 100 },
      headers: { Authorization: `Bearer ${longo}` },
      timeout: 30000
    });
    paginas = Array.isArray(data?.data) ? data.data : [];
  } catch (err) {
    logger.error(`Messenger [lista de páginas]: ${detalhe(err)}`);
    throw err;
  }

  // Só Página em que a pessoa pode responder mensagens. Sem `tasks` na
  // resposta, aceita — a Meta decide na hora de enviar.
  const aptas = paginas.filter(
    p =>
      p.access_token &&
      (!Array.isArray(p.tasks) ||
        p.tasks.some((t: string) => ["MESSAGING", "MANAGE"].includes(t)))
  );

  if (!aptas.length) {
    throw new AppError(
      "Nenhuma Página do Facebook disponível para esta conta. Você precisa ser administrador (ou ter acesso a mensagens) de uma Página.",
      400
    );
  }

  const handle = randomBytes(24).toString("hex");
  await cacheLayer.set(
    chavePendente(companyId, handle),
    JSON.stringify(
      aptas.map(p => ({ id: String(p.id), name: p.name, token: p.access_token }))
    ),
    "EX",
    PENDENTE_TTL_SEGUNDOS
  );

  logger.info(
    `Messenger: ${aptas.length} Página(s) autorizada(s) — empresa ${companyId}`
  );

  return {
    handle,
    pages: aptas.map(p => ({ id: String(p.id), name: p.name }))
  };
};

export interface CredenciaisMessenger {
  messengerPageId: string;
  messengerPageName: string;
  messengerPageToken: string;
}

/**
 * Troca o handle + a Página escolhida pelas credenciais, no SERVIDOR.
 *
 * Recusa a Página que já está em outra conexão: o webhook é por Página, e duas
 * conexões a disputariam — a segunda gravaria as conversas da primeira. A
 * inscrição nos webhooks é FATAL de propósito: conexão que não recebe é só
 * aparência de conexão.
 */
export const ResgatarPagina = async (
  companyId: number,
  handle: string,
  pageId: string,
  whatsappIdAtual?: number
): Promise<CredenciaisMessenger | null> => {
  if (!handle || !pageId) return null;

  const chave = chavePendente(companyId, handle);
  const bruto = await cacheLayer.get(chave);
  if (!bruto) return null;

  const pagina = (
    JSON.parse(bruto) as { id: string; name: string; token: string }[]
  ).find(p => p.id === String(pageId));
  if (!pagina) {
    throw new AppError("A Página escolhida não está entre as autorizadas.", 400);
  }

  const emUso = await Whatsapp.findOne({
    where: {
      messengerPageId: pagina.id,
      ...(whatsappIdAtual ? { id: { [Op.ne]: whatsappIdAtual } } : {})
    },
    attributes: ["id", "name"]
  });
  if (emUso) {
    throw new AppError(
      `A Página "${pagina.name}" já está ligada à conexão "${emUso.name}". Uma Página só pode atender uma conexão.`,
      400
    );
  }

  try {
    await subscribePage(pagina.id, pagina.token);
  } catch (err) {
    logger.error(`Messenger [inscrição no webhook]: ${detalhe(err)}`);
    throw new AppError(
      `Não foi possível inscrever a Página nos webhooks: ${detalhe(err)}`,
      400
    );
  }

  await cacheLayer.del(chave);

  return {
    messengerPageId: pagina.id,
    messengerPageName: pagina.name,
    messengerPageToken: pagina.token
  };
};
