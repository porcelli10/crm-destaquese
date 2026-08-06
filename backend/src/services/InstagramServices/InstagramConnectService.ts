import axios from "axios";
import { logger } from "../../utils/logger";
import { subscribePageToApp, getInstagramApiVersion } from "./instagramApi";

/**
 * Conexão de uma conta do Instagram pelo Facebook Login for Business.
 *
 * O popup do frontend devolve um `code`; aqui trocamos por um token de usuário,
 * listamos as Páginas que ele administra, e de cada Página tiramos a conta do
 * Instagram vinculada. O token que fica guardado é o *da Página* — é ele que
 * a Instagram Messaging API aceita.
 *
 * Por que passa por Página: esta é a "Instagram API com Facebook Login". A
 * variante com Instagram Login dispensa a Página, mas usaria outro app e outro
 * fluxo de token — e o app "Coex Destaque-se" já existe, já é o do WhatsApp
 * oficial e já é o dono da callback URL. Um segundo app significaria uma
 * segunda revisão da Meta, do zero.
 *
 * ATENÇÃO: use a configuração de login DE INSTAGRAM. Não acrescente escopos do
 * Instagram na configuração do WhatsApp — ela está amarrada ao
 * `whatsapp_business_app_onboarding` e mexer nela arrisca a Coexistência.
 */

const GRAPH_BASE = "https://graph.facebook.com";

const getAppId = (): string => process.env.FACEBOOK_APP_ID || "";
const getAppSecret = (): string => process.env.FACEBOOK_APP_SECRET || "";

export interface InstagramAccountOption {
  instagramUserId: string;
  instagramUsername: string | null;
  instagramPageId: string;
  instagramPageName: string | null;
  instagramAccessToken: string;
  /** nome sugerido para a conexão */
  suggestedName: string;
}

const exchangeCodeForToken = async (code: string): Promise<string> => {
  const { data } = await axios.get(
    `${GRAPH_BASE}/${getInstagramApiVersion()}/oauth/access_token`,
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
    throw new Error(
      "Falha ao obter o token de acesso (resposta sem access_token)"
    );
  }
  return token;
};

/**
 * Lista as Páginas do usuário já trazendo o token de cada uma e a conta do
 * Instagram vinculada — tudo num pedido só. `instagram_business_account` vem
 * nulo quando a Página não tem Instagram profissional conectado, e essas são
 * descartadas: oferecê-las ao usuário só produziria uma conexão que nunca
 * recebe mensagem.
 */
const fetchPagesWithInstagram = async (
  userToken: string
): Promise<InstagramAccountOption[]> => {
  const { data } = await axios.get(
    `${GRAPH_BASE}/${getInstagramApiVersion()}/me/accounts`,
    {
      params: {
        fields:
          "id,name,access_token,instagram_business_account{id,username,name}",
        limit: 200
      },
      headers: { Authorization: `Bearer ${userToken}` },
      timeout: 30000
    }
  );

  const pages: any[] = data?.data || [];

  return pages
    .filter(page => page?.instagram_business_account?.id)
    .map(page => {
      const ig = page.instagram_business_account;
      return {
        instagramUserId: ig.id,
        instagramUsername: ig.username || null,
        instagramPageId: page.id,
        instagramPageName: page.name || null,
        instagramAccessToken: page.access_token,
        suggestedName: ig.username
          ? `@${ig.username}`
          : ig.name || page.name || `Instagram ${ig.id}`
      };
    });
};

/**
 * Troca o code pelas contas do Instagram disponíveis. Não grava nada: quem
 * escolhe a conta é o usuário na tela, e a conexão só nasce quando ele salva.
 */
export const ListInstagramAccountsService = async (
  code: string
): Promise<InstagramAccountOption[]> => {
  if (!getAppId() || !getAppSecret()) {
    throw new Error(
      "Conexão do Instagram não configurada: defina FACEBOOK_APP_ID e FACEBOOK_APP_SECRET no .env do backend."
    );
  }

  const userToken = await exchangeCodeForToken(code);
  const accounts = await fetchPagesWithInstagram(userToken);

  logger.info(
    `Instagram: ${accounts.length} conta(s) profissional(is) encontrada(s) no login`
  );

  return accounts;
};

/**
 * Inscreve o app nos webhooks da Página escolhida.
 *
 * NÃO é best-effort de propósito: sem a inscrição a conexão salva bonitinho, o
 * envio funciona e nenhuma mensagem chega — uma falha que só apareceria quando
 * um cliente escrevesse, longe de quem clicou em conectar. Melhor recusar
 * agora e dizer o motivo.
 */
export const SubscribeInstagramPageService = async (
  pageId: string,
  pageAccessToken: string
): Promise<void> => {
  await subscribePageToApp(pageId, pageAccessToken);
  logger.info(`Instagram: app inscrito nos webhooks da Página ${pageId}`);
};
