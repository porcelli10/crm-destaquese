import axios from "axios";
import { randomBytes } from "crypto";
import { sign, verify } from "jsonwebtoken";
import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import authConfig from "../../config/auth";
import Whatsapp from "../../models/Whatsapp";
import { cacheLayer } from "../../libs/cache";
import { logger } from "../../utils/logger";
import {
  GRAPH_BASE,
  getInstagramApiVersion,
  subscribeInstagramAccount
} from "./instagramApi";

/**
 * Conexão de uma conta do Instagram pela **Instagram API com Instagram Login**.
 *
 * Não passa por Página do Facebook, e por isso não usa o SDK JS do Facebook: o
 * login do Instagram é um redirecionamento comum, sem `FB.login` e sem
 * "configuração de login". O popup vai ao Instagram, o Instagram devolve o
 * `code` ao BACKEND (rota pública de callback) e o backend guarda o token —
 * o mesmo desenho da Agenda do Google, e pela mesma razão: assim o token não
 * transita pelo navegador.
 *
 * Credenciais: o produto Instagram tem **App ID e App Secret próprios**, que
 * NÃO são os do Facebook. Ficam no mesmo app "Coex Destaque-se" (App Dashboard
 * → Instagram → API setup with Instagram login), então não há app novo nem
 * revisão da Meta do zero — mas usar `FACEBOOK_APP_ID` aqui devolve
 * `Invalid platform app`.
 *
 * O token vale 60 dias e é renovado por `RenovarTokensInstagramService`.
 */

/** Onde nasce o consentimento. Note que NÃO é graph.instagram.com. */
const AUTH_BASE = "https://www.instagram.com";

/** Onde o `code` vira token. Também não é graph.instagram.com. */
const TOKEN_BASE = "https://api.instagram.com";

/**
 * `instagram_business_basic` lê o perfil da conta; o resto é DM.
 *
 * Nada além disso: comentários, publicação e insights têm escopo próprio, e
 * pedir permissão que o produto não usa é motivo de recusa no App Review — a
 * mesma regra já aplicada ao `calendar.readonly` da Agenda do Google.
 */
const SCOPES = ["instagram_business_basic", "instagram_business_manage_messages"];

const PURPOSE = "instagram-oauth";

/** Quanto tempo a credencial recém-obtida espera o usuário salvar a conexão. */
const PENDENTE_TTL_SEGUNDOS = 15 * 60;

/** Renova o que vence dentro deste prazo. Ver RenovarTokensInstagramService. */
export const DIAS_PARA_RENOVAR = 10;

const getAppId = (): string => process.env.INSTAGRAM_APP_ID || "";
const getAppSecret = (): string => process.env.INSTAGRAM_APP_SECRET || "";
const getRedirectUri = (): string => process.env.INSTAGRAM_REDIRECT_URI || "";

export const credenciaisConfiguradas = (): boolean =>
  Boolean(getAppId() && getAppSecret() && getRedirectUri());

const exigirConfiguracao = (): void => {
  if (!credenciaisConfiguradas()) {
    throw new AppError(
      "Conexão do Instagram não configurada: defina INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET e INSTAGRAM_REDIRECT_URI no backend.",
      400
    );
  }
};

/**
 * O `state` é um JWT curto, não um id solto.
 *
 * A rota de callback é PÚBLICA — o Instagram redireciona o navegador para lá,
 * sem cabeçalho de sessão. Se o state fosse só o companyId, qualquer um
 * chamaria o callback com o id de outra empresa e plantaria a própria conta
 * nela. Mesma regra do callback da Agenda do Google.
 */
export const assinarState = (companyId: number, userId: number): string =>
  sign({ companyId, userId, purpose: PURPOSE }, authConfig.secret, {
    expiresIn: "10m"
  });

export const lerState = (state: string): { companyId: number } => {
  try {
    const payload = verify(state, authConfig.secret) as any;
    if (payload?.purpose !== PURPOSE || !payload?.companyId) {
      throw new Error("state fora de propósito");
    }
    return { companyId: Number(payload.companyId) };
  } catch (err) {
    throw new AppError(
      "A autorização expirou ou é inválida. Tente conectar novamente.",
      400
    );
  }
};

/**
 * URL da tela de consentimento, para o frontend abrir num popup.
 *
 * Quem redireciona é o NAVEGADOR. Se o backend respondesse 302, o axios
 * seguiria o redirect por baixo dos panos e o usuário nunca veria a tela do
 * Instagram — a mesma armadilha anotada no GoogleCalendarController.
 */
export const UrlDeAutorizacaoService = (
  companyId: number,
  userId: number
): string => {
  exigirConfiguracao();

  const params = new URLSearchParams({
    client_id: getAppId(),
    redirect_uri: getRedirectUri(),
    response_type: "code",
    scope: SCOPES.join(","),
    state: assinarState(companyId, userId)
  });

  return `${AUTH_BASE}/oauth/authorize?${params.toString()}`;
};

/**
 * Carimba a etapa e a URL no erro antes de deixá-lo subir.
 *
 * O callback faz quatro chamadas à Meta e o log só dizia "Instagram callback:
 * <mensagem>". Quando a Meta respondeu `#100 Unsupported request - method type:
 * get`, não havia como saber QUAL das quatro falhou — as três GET são
 * estruturalmente válidas quando sondadas sem token, então o erro só existe com
 * token real e não dá para reproduzir por fora. Sem a etapa no log, diagnosticar
 * exige pedir ao usuário que repita o passo, que foi o que aconteceu.
 */
/**
 * Segredo vira "<12 chars>" no log. Sem isso, diagnosticar exigiria escolher
 * entre não ver nada e imprimir a credencial num log que qualquer um com acesso
 * ao container lê.
 */
const redigir = (valor: any): string =>
  valor === undefined || valor === null
    ? "AUSENTE"
    : String(valor).length === 0
    ? "VAZIO"
    : `<${String(valor).length} chars>`;

const descreverParams = (params: any): string => {
  if (!params) return "(sem params)";
  return Object.entries(params)
    .map(([k, v]) =>
      k === "client_secret" || k === "access_token"
        ? `${k}=${redigir(v)}`
        : `${k}=${v}`
    )
    .join("&");
};

const comEtapa = async <T>(
  etapa: string,
  url: string,
  fn: () => Promise<T>
): Promise<T> => {
  try {
    return await fn();
  } catch (err: any) {
    const meta = err?.response?.data?.error;
    const detalhe = meta
      ? `#${meta.code}${meta.error_subcode ? `/${meta.error_subcode}` : ""} ${meta.message}`
      : err?.response?.data?.error_message || err?.message || String(err);

    logger.error(`Instagram [${etapa}] ${url} → ${detalhe}`);

    // O que SAIU, não o que eu acho que saiu. A hipótese de que um parâmetro
    // não estava chegando só se confirma (ou cai) olhando o config do axios.
    const cfg = err?.config;
    if (cfg) {
      logger.error(
        `Instagram [${etapa}] enviado: ${String(cfg.method).toUpperCase()} ${cfg.url} ? ${descreverParams(cfg.params)}`
      );
    }
    logger.error(
      `Instagram [${etapa}] resposta crua: ${JSON.stringify(err?.response?.data)}`
    );

    throw err;
  }
};

/** Token de curta duração (1h) + o id da conta que autorizou. */
const trocarCodigoPorTokenCurto = async (
  code: string
): Promise<{ accessToken: string; userId: string }> => {
  // O Instagram acrescenta "#_" ao final do code na URL de retorno. O fragmento
  // não chega ao servidor, mas já apareceu colado no valor em algumas versões
  // do fluxo — tirar é barato, e o erro que ele causa ("Invalid authorization
  // code") não aponta para a causa.
  const limpo = String(code).replace(/#_$/, "");

  const body = new URLSearchParams({
    client_id: getAppId(),
    client_secret: getAppSecret(),
    grant_type: "authorization_code",
    redirect_uri: getRedirectUri(),
    code: limpo
  });

  const url = `${TOKEN_BASE}/oauth/access_token`;
  const { data } = await comEtapa("troca do code", url, () =>
    axios.post(url, body, {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      timeout: 30000
    })
  );

  if (!data?.access_token) {
    throw new AppError("O Instagram não devolveu o token de acesso.", 400);
  }

  // O prefixo diz o TIPO do token: "IGAA" é do Business Login for Instagram,
  // "EAA" é do Facebook. O endpoint de troca por 60 dias trata os dois de forma
  // diferente, e a doc da Meta ilustra o exemplo com um token EAA — saber qual
  // chegou é o que separa "endpoint errado" de "token de outro tipo".
  logger.info(
    `Instagram: token curto obtido (prefixo ${String(data.access_token).slice(
      0,
      4
    )}, ${String(data.access_token).length} chars); campos na resposta: ${Object.keys(
      data
    ).join(",")}; permissoes: ${data.permissions || "(nenhuma)"}`
  );

  return { accessToken: data.access_token, userId: String(data.user_id || "") };
};

const descreverErroMeta = (err: any): string => {
  const meta = err?.response?.data?.error;
  return meta
    ? `${meta.type} #${meta.code} ${meta.message}`
    : err?.response?.data?.error_message || err?.message || String(err);
};

/**
 * Promove o token para 60 dias, e **não derruba a conexão se não conseguir**.
 *
 * ## Por que isso não é best-effort por preguiça
 *
 * `graph.instagram.com/access_token` não existe para este app. Medido em
 * produção em 2026-08-06 com um token IGAA real: as duas tentativas seguintes
 * responderam `IGApiException #100 Unsupported request - method type: <verbo>`,
 * ecoando o verbo enviado —
 *
 *   - `GET  /access_token`  → "method type: get"
 *   - `POST /access_token`  → "method type: post"
 *
 * — e o caminho versionado e o token via `Bearer` deram o mesmo. Rejeitar GET
 * *e* POST, repetindo o verbo de volta, é o que a Graph responde quando não
 * consegue **rotear** a requisição; não é restrição de método. A chamada é
 * exatamente a que a referência da Meta especifica
 * (developers.facebook.com/docs/instagram-platform/reference/access_token),
 * e o token está bom: IGAA de 213 chars, com `instagram_business_basic` e
 * `instagram_business_manage_messages` concedidas.
 *
 * Ou seja: o obstáculo está na configuração do app do lado da Meta, não no
 * nosso payload — e nenhuma variante nossa contorna isso.
 *
 * ## A escolha
 *
 * Antes, falhar aqui abortava a conexão inteira, e o canal ficava 100%
 * inutilizável por causa da **validade** do token, não da capacidade dele. O
 * mesmo token conversa: é ele que `/me` e `subscribed_apps` usam em seguida.
 *
 * Então tentamos, nesta ordem:
 *   1. `ig_exchange_token` — o caminho documentado;
 *   2. `ig_refresh_token`  — se o token já nascer longo, é este que renova;
 *   3. seguir com o token como está, gravando a validade como DESCONHECIDA.
 *
 * O passo 3 é honesto, não otimista: `instagramTokenExpiresAt` fica nulo, o
 * job diário tenta renovar todo dia (nulo entra no filtro) e loga o motivo
 * enquanto não der. Se o token for mesmo de 1h, a conexão cai em uma hora — e
 * o WARN abaixo diz isso em letras claras, para não parecer defeito novo.
 */
const promoverToken = async (
  shortToken: string
): Promise<{ accessToken: string; expiresAt: Date | null }> => {
  const tentativas = [
    { nome: "ig_exchange_token", caminho: "access_token", grant: "ig_exchange_token" },
    { nome: "ig_refresh_token", caminho: "refresh_access_token", grant: "ig_refresh_token" }
  ];

  const falhas: string[] = [];

  for (const t of tentativas) {
    try {
      const { data } = await axios.get(`${GRAPH_BASE}/${t.caminho}`, {
        params: {
          grant_type: t.grant,
          client_secret: getAppSecret(),
          access_token: shortToken
        },
        timeout: 30000
      });

      if (data?.access_token) {
        logger.info(
          `Instagram: token promovido por ${t.nome} (expires_in=${data.expires_in})`
        );
        return {
          accessToken: data.access_token,
          expiresAt: calcularExpiracao(data.expires_in)
        };
      }
      falhas.push(`${t.nome}: 200 sem access_token`);
    } catch (err: any) {
      falhas.push(`${t.nome}: ${descreverErroMeta(err)}`);
    }
  }

  logger.warn(
    `Instagram: NÃO foi possível obter token de 60 dias — seguindo com o token do login, validade DESCONHECIDA.\n` +
      `  Tentativas: ${falhas.join(" | ")}\n` +
      `  Consequência: se este token for o de 1h, a conexão para de funcionar dentro de uma hora e será preciso reconectar.\n` +
      `  Causa provável: a configuração do produto Instagram no app da Meta — o endpoint de troca não responde para este app.`
  );

  return { accessToken: shortToken, expiresAt: null };
};

/**
 * `expires_in` vem em segundos. Quando não vem, assumimos 60 dias — que é o
 * valor documentado. Assumir "não expira" seria pior: o job nunca renovaria e a
 * conexão cairia sozinha.
 */
const calcularExpiracao = (expiresIn: any): Date => {
  const segundos = Number(expiresIn) || 60 * 24 * 3600;
  return new Date(Date.now() + segundos * 1000);
};

interface PerfilDaConta {
  /** `user_id`: o id usado na rota de envio e (quase sempre) no webhook */
  instagramUserId: string;
  /** `id`: o outro id da mesma conta, app-scoped */
  instagramAppScopedId: string;
  instagramUsername: string | null;
}

/**
 * Descobre a conta autorizada. **Não pode falhar a conexão**, porque não
 * precisa: a resposta da troca do `code` já traz o `user_id`, e é ele que a
 * rota de envio e o webhook usam. O `/me` só acrescenta o `@usuario`, que é
 * cosmético — sem ele a conexão nasce com o id no lugar do nome.
 *
 * Sondamos três caminhos porque, medido em produção em 2026-08-06, um token
 * IGAA válido levou `IGApiException #100 Unsupported request` em TODA chamada
 * a `graph.instagram.com` — inclusive `/v21.0/me`, que é o caminho documentado.
 * Enquanto a causa (do lado da Meta) não está identificada, tentar as três e
 * registrar o resultado de cada uma custa 3 requisições e evita mais uma
 * rodada de reautorização do usuário a cada palpite.
 */
const buscarPerfilDaConta = async (
  accessToken: string,
  userIdDoLogin: string
): Promise<PerfilDaConta> => {
  const versao = getInstagramApiVersion();

  const caminhos = [
    { nome: "/me sem versao", url: `${GRAPH_BASE}/me` },
    { nome: "/me com versao", url: `${GRAPH_BASE}/${versao}/me` },
    { nome: "/{user_id} sem versao", url: `${GRAPH_BASE}/${userIdDoLogin}` }
  ];

  const falhas: string[] = [];

  for (const caminho of caminhos) {
    if (caminho.url.endsWith("/")) continue;
    try {
      const { data } = await axios.get(caminho.url, {
        params: { fields: "user_id,username" },
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 30000
      });

      const userId = String(data?.user_id || data?.id || "");
      if (userId) {
        logger.info(
          `Instagram: perfil lido por "${caminho.nome}" — @${data?.username || "sem username"} (${userId})`
        );
        return {
          instagramUserId: userId,
          instagramAppScopedId: String(data?.id || ""),
          instagramUsername: data?.username || null
        };
      }
      falhas.push(`${caminho.nome}: 200 sem id`);
    } catch (err: any) {
      falhas.push(`${caminho.nome}: ${descreverErroMeta(err)}`);
    }
  }

  if (!userIdDoLogin) {
    throw new AppError(
      "Não foi possível identificar a conta do Instagram autorizada.",
      400
    );
  }

  logger.warn(
    `Instagram: nenhum caminho de perfil respondeu — usando o user_id do login (${userIdDoLogin}).\n` +
      `  Tentativas: ${falhas.join(" | ")}\n` +
      `  A conexão nasce sem o @usuario; isso é cosmético e não impede enviar nem receber.`
  );

  return {
    instagramUserId: userIdDoLogin,
    instagramAppScopedId: "",
    instagramUsername: null
  };
};

export interface ContaConectada {
  /** Chave de uso único que o frontend devolve no salvar. NÃO é o token. */
  handle: string;
  instagramUserId: string;
  instagramUsername: string | null;
  suggestedName: string;
}

const chavePendente = (companyId: number, handle: string): string =>
  `instagram:pending:${companyId}:${handle}`;

/**
 * Fluxo completo do callback: troca o code, promove o token para 60 dias,
 * identifica a conta, inscreve nos webhooks e guarda a credencial em Redis à
 * espera do salvar.
 *
 * **O token não vai para o navegador.** O frontend recebe só um `handle` de uso
 * único; quem troca handle por token é o CreateWhatsAppService, no servidor. No
 * fluxo antigo o token de Página trafegava dentro do formulário — um segredo
 * que envia DM em nome do cliente não tem por que passar pelo browser.
 *
 * A inscrição nos webhooks NÃO é best-effort: sem ela a conexão salva, o envio
 * funciona e nenhuma mensagem chega — falha que só apareceria quando um cliente
 * escrevesse, longe de quem clicou em conectar.
 */
export const ConectarInstagramService = async (
  companyId: number,
  code: string
): Promise<ContaConectada> => {
  exigirConfiguracao();

  const curto = await trocarCodigoPorTokenCurto(code);
  const longo = await promoverToken(curto.accessToken);
  const perfil = await buscarPerfilDaConta(longo.accessToken, curto.userId);

  await comEtapa(
    "inscricao no webhook",
    `${GRAPH_BASE}/${getInstagramApiVersion()}/${perfil.instagramUserId}/subscribed_apps`,
    () => subscribeInstagramAccount(perfil.instagramUserId, longo.accessToken)
  );

  const handle = randomBytes(24).toString("hex");

  await cacheLayer.set(
    chavePendente(companyId, handle),
    JSON.stringify({
      instagramUserId: perfil.instagramUserId,
      instagramAppScopedId: perfil.instagramAppScopedId,
      instagramUsername: perfil.instagramUsername,
      instagramAccessToken: longo.accessToken,
      instagramTokenExpiresAt: longo.expiresAt
        ? longo.expiresAt.toISOString()
        : null
    }),
    "EX",
    PENDENTE_TTL_SEGUNDOS
  );

  logger.info(
    `Instagram: conta ${perfil.instagramUserId} (${
      perfil.instagramUsername || "sem @"
    }) autorizada e inscrita nos webhooks — empresa ${companyId}`
  );

  return {
    handle,
    instagramUserId: perfil.instagramUserId,
    instagramUsername: perfil.instagramUsername,
    suggestedName: perfil.instagramUsername
      ? `@${perfil.instagramUsername}`
      : `Instagram ${perfil.instagramUserId}`
  };
};

export interface CredenciaisInstagram {
  instagramUserId: string;
  instagramAppScopedId: string;
  instagramUsername: string;
  instagramAccessToken: string;
  /** Nulo quando a Meta não deixou promover o token — ver promoverToken. */
  instagramTokenExpiresAt: Date | null;
}

/**
 * Troca o handle pela credencial guardada, e apaga a chave: um handle vale uma
 * vez só. Chamado por Create/UpdateWhatsAppService no momento de salvar.
 *
 * Devolve null quando o handle não existe mais (expirou, ou já foi usado) —
 * quem chama decide, porque na edição de uma conexão já conectada não haver
 * handle é o caso NORMAL, não um erro.
 */
export const ResgatarConexaoPendente = async (
  companyId: number,
  handle: string
): Promise<CredenciaisInstagram | null> => {
  if (!handle) return null;

  const chave = chavePendente(companyId, handle);
  const bruto = await cacheLayer.get(chave);
  if (!bruto) return null;

  await cacheLayer.del(chave);

  const dados = JSON.parse(bruto);
  return {
    instagramUserId: dados.instagramUserId,
    instagramAppScopedId: dados.instagramAppScopedId,
    instagramUsername: dados.instagramUsername || "",
    instagramAccessToken: dados.instagramAccessToken,
    instagramTokenExpiresAt: dados.instagramTokenExpiresAt
      ? new Date(dados.instagramTokenExpiresAt)
      : null
  };
};

/**
 * Renova um token de 60 dias por mais 60. Roda no InstagramTokenMonitor.
 *
 * Duas regras da Meta que explicam o desenho do job:
 *
 * 1. O token precisa ter **pelo menos 24h de vida** para poder ser renovado —
 *    por isso não renovamos no ato da conexão, e o job só olha o que está
 *    perto de vencer.
 * 2. Token **já expirado não se renova**. Não há recuperação automática: o
 *    usuário tem de reconectar. É a razão da margem de 10 dias, e não de 1.
 */
export const RenovarTokenInstagram = async (
  whatsapp: Whatsapp
): Promise<void> => {
  const { data } = await axios.get(`${GRAPH_BASE}/refresh_access_token`, {
    params: {
      grant_type: "ig_refresh_token",
      access_token: whatsapp.instagramAccessToken
    },
    timeout: 30000
  });

  if (!data?.access_token) {
    throw new Error("resposta sem access_token");
  }

  await whatsapp.update({
    instagramAccessToken: data.access_token,
    instagramTokenExpiresAt: calcularExpiracao(data.expires_in)
  });
};

/**
 * Renova todas as conexões de Instagram perto de vencer.
 *
 * Falha de uma conexão não impede as outras: um token revogado pelo cliente
 * (que desinstalou o app no Instagram) é permanente, e deixá-lo derrubar o laço
 * faria uma conta quebrada travar a renovação de todas as demais.
 */
export const RenovarTokensInstagramService = async (): Promise<void> => {
  const limite = new Date(
    Date.now() + DIAS_PARA_RENOVAR * 24 * 60 * 60 * 1000
  );

  const conexoes = await Whatsapp.findAll({
    where: {
      channel: "instagram",
      instagramAccessToken: { [Op.ne]: null },
      // Validade NULA entra também: é a conexão que nasceu sem conseguir a
      // promoção para 60 dias (ver promoverToken). Deixá-la de fora seria
      // esquecer justamente a que mais precisa de renovação — e o job é o
      // único lugar onde a Meta pode voltar a aceitar sem ninguém reconectar.
      [Op.or]: [
        { instagramTokenExpiresAt: { [Op.lt]: limite } },
        { instagramTokenExpiresAt: { [Op.is]: null } }
      ]
    }
  });

  if (!conexoes.length) return;

  logger.info(
    `Instagram: ${conexoes.length} token(s) perto de vencer — renovando`
  );

  for (const whatsapp of conexoes) {
    try {
      await RenovarTokenInstagram(whatsapp);
      logger.info(
        `Instagram: token da conexão ${whatsapp.id} renovado até ${whatsapp.instagramTokenExpiresAt?.toISOString()}`
      );
    } catch (err: any) {
      const meta = err?.response?.data?.error;
      logger.error(
        `Instagram: falha ao renovar o token da conexão ${whatsapp.id} (${
          whatsapp.name
        }): ${
          meta ? `#${meta.code} ${meta.message}` : err?.message || String(err)
        }. A conexão precisará ser reconectada na tela.`
      );
    }
  }
};
