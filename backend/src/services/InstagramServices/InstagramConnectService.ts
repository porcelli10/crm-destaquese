import axios from "axios";
import marcarInstagramDesconectadoSeTokenInvalido from "./MarcarInstagramDesconectadoService";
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
/**
 * Para quem o popup pode entregar o resultado (o `handle`).
 *
 * O padrão é o próprio painel (FRONTEND_URL). Outros sistemas que conectam o
 * Instagram por esta API, sem passar pelo painel (o SaaS de agentes, que
 * cria a conexão pela integração), entram em INSTAGRAM_ORIGENS_EXTRAS,
 * separados por vírgula: `https://agentefixai.destaqueseagora.com.br`.
 *
 * Lista fechada de propósito: o `handle` vale uma conexão; entregá-lo a
 * qualquer origem que o pedisse deixaria outro site recebê-lo.
 */
export const origemPermitida = (origem?: string | null): string | null => {
  if (!origem) return null;
  let normalizada: string;
  try {
    normalizada = new URL(origem).origin;
  } catch {
    return null;
  }
  const permitidas = [
    process.env.FRONTEND_URL,
    ...(process.env.INSTAGRAM_ORIGENS_EXTRAS || "").split(",")
  ]
    .map(o => {
      try {
        return o ? new URL(o.trim()).origin : "";
      } catch {
        return "";
      }
    })
    .filter(Boolean);
  return permitidas.includes(normalizada) ? normalizada : null;
};

export const assinarState = (
  companyId: number,
  userId: number,
  origem?: string | null
): string =>
  sign(
    { companyId, userId, purpose: PURPOSE, ...(origem ? { origem } : {}) },
    authConfig.secret,
    { expiresIn: "10m" }
  );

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
      // Confere de novo: a lista pode ter mudado entre o pedido e a volta.
      origem: origemPermitida(payload.origem)
    };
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
  userId: number,
  origem?: string | null
): string => {
  exigirConfiguracao();

  // Origem pedida e fora da lista é erro explícito, não queda silenciosa pro
  // painel: senão o popup "conectaria" e a janela que pediu nunca saberia.
  const destino = origemPermitida(origem);
  if (origem && !destino) {
    throw new AppError(`Origem não permitida para o Instagram: ${origem}`, 400);
  }

  const params = new URLSearchParams({
    client_id: getAppId(),
    redirect_uri: getRedirectUri(),
    response_type: "code",
    scope: SCOPES.join(","),
    state: assinarState(companyId, userId, destino),
    // Sem isto, um navegador já logado numa conta do Instagram pode atravessar
    // a tela de consentimento sem perguntar nada e conectar a conta ERRADA —
    // calada. O sintoma seria "conectou, mas nenhuma DM chega", longe da causa.
    // Mesma razão do `prompt=consent` na Agenda do Google.
    force_reauth: "true"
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
    ).join(",")}; permissoes: ${data.permissions || "(nenhuma)"}; conta ${data.user_id || "(sem user_id)"}`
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
 * Promove o token de 1h para 60 dias. **Falhar aqui derruba a conexão**, de
 * propósito.
 *
 * O caminho é UM: `ig_exchange_token`. Não há cascata porque não há escolha —
 * o que chega aqui é o token curto recém-saído da troca do `code`, e
 * `ig_refresh_token` só aceita token que já seja longo e tenha ≥ 24h de vida.
 * Como fallback ele nunca poderia funcionar; renovar é papel do
 * `RenovarTokensInstagramService`, que roda no job diário.
 *
 * ## Por que é fatal
 *
 * Até 2026-08-07 esta função tolerava a falha e seguia com o token do login,
 * gravando validade nula. Aquilo era uma muleta para o `IGApiException #100`
 * que derrubava TODA chamada a `graph.instagram.com`, e existia para não
 * inutilizar o canal por causa da validade do token enquanto a causa não era
 * conhecida.
 *
 * A causa era a conta não ter papel no app (Testador do Instagram). Resolvida
 * e medida em produção em 2026-08-07 com token real: `/me`, `subscribed_apps`,
 * `me/conversations` e `ig_refresh_token` respondem normalmente.
 *
 * Com o obstáculo removido, tolerar a falha só produziria o pior desfecho
 * possível: uma conexão que salva bonito, envia e recebe por uma hora e então
 * morre sozinha — o defeito aparecendo longe de quem clicou em conectar. É a
 * mesma régua já aplicada à inscrição no webhook.
 */
const promoverToken = async (
  shortToken: string,
  userId: string
): Promise<{ accessToken: string; expiresAt: Date }> => {
  const url = `${GRAPH_BASE}/access_token`;

  const { data } = await comEtapa(
    // A conta vai no rótulo da etapa porque este é o passo que mais falha, e o
    // erro que ele devolve (#100) não diz de quem é: sem o `user_id` aqui,
    // "quem tentou conectar?" só se responde perguntando à pessoa.
    `troca por 60 dias, conta ${userId || "(sem user_id)"}`,
    url,
    () =>
      axios.get(url, {
        params: {
          grant_type: "ig_exchange_token",
          client_secret: getAppSecret(),
          access_token: shortToken
        },
        timeout: 30000
      })
  );

  if (!data?.access_token) {
    throw new AppError(
      "O Instagram não devolveu o token de longa duração. Tente conectar novamente.",
      400
    );
  }

  logger.info(`Instagram: token promovido a 60 dias (expires_in=${data.expires_in})`);

  return {
    accessToken: data.access_token,
    expiresAt: calcularExpiracao(data.expires_in)
  };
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
 * Um caminho só: `/me` sem versão. Havia três sondagens aqui, muleta do
 * `IGApiException #100` de 2026-08-06 — enquanto a causa era desconhecida,
 * gastar 3 requisições era mais barato do que gastar uma reautorização do
 * usuário por palpite. Medido em produção em 2026-08-07, com a conta já
 * testadora do app, `/me` responde; as outras duas nunca foram necessárias.
 *
 * O `fields` pede `user_id,username`, e a Meta devolve o `id` app-scoped junto
 * sem ser pedido (conferido no mesmo teste) — que é de onde sai o
 * `instagramAppScopedId`.
 */
const buscarPerfilDaConta = async (
  accessToken: string,
  userIdDoLogin: string
): Promise<PerfilDaConta> => {
  try {
    const { data } = await axios.get(`${GRAPH_BASE}/me`, {
      params: { fields: "user_id,username" },
      headers: { Authorization: `Bearer ${accessToken}` },
      timeout: 30000
    });

    const userId = String(data?.user_id || data?.id || "");
    if (userId) {
      logger.info(
        `Instagram: perfil lido — @${data?.username || "sem username"} (${userId})`
      );
      return {
        instagramUserId: userId,
        instagramAppScopedId: String(data?.id || ""),
        instagramUsername: data?.username || null
      };
    }
    logger.warn("Instagram: /me respondeu 200 sem id.");
  } catch (err: any) {
    logger.warn(`Instagram: /me falhou — ${descreverErroMeta(err)}`);
  }

  if (!userIdDoLogin) {
    throw new AppError(
      "Não foi possível identificar a conta do Instagram autorizada.",
      400
    );
  }

  logger.warn(
    `Instagram: usando o user_id do login (${userIdDoLogin}).\n` +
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
  const longo = await promoverToken(curto.accessToken, curto.userId);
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
  /**
   * Sempre preenchido em conexão nova (o `promoverToken` falha se não
   * conseguir). Continua opcional pelas conexões criadas antes de 2026-08-07.
   */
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
      // Validade NULA entra também. Conexão nova não nasce mais assim — desde
      // 2026-08-07 o `promoverToken` falha a conexão em vez de gravar nulo —,
      // mas as criadas antes disso ficaram no banco com validade desconhecida,
      // e são justamente as que mais precisam de renovação.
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
      await marcarInstagramDesconectadoSeTokenInvalido(whatsapp, err);
    }
  }
};
