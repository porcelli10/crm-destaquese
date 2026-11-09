import axios from "axios";
import { logger } from "../../utils/logger";

/**
 * O que fala com o Google. Só transporte — as regras de quando enviar ficam no
 * `SendTicketGoogleConversionService`.
 *
 * ## Duas APIs, e por quê (2026-11-09)
 *
 * - **Google Ads API** (`googleads.googleapis.com`): ler a conta, as ações de
 *   conversão e o vínculo com o MCC; criar a ação "Venda no CRM"; convidar a
 *   conta para o MCC.
 * - **Data Manager API** (`datamanager.googleapis.com`): ENVIAR a venda. O
 *   `uploadClickConversions` da Google Ads API, que era o caminho daqui,
 *   responde `CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE` para integração nova
 *   ("New integrations ... should use the Data Manager API") — medido em
 *   09/11/2026 na conta da ITV Manaus.
 *
 * ## Sem developer token
 *
 * O Google aposentou o developer token em 09/2026: o nível de acesso é do
 * PROJETO Cloud. O nosso ("Atendimento WhatsApp") está em **Exploração**
 * (2.880 operações/dia em conta real): lê tudo e cria ação de conversão, mas
 * NÃO manda convite de vínculo ("not allowed for use with explorer access") —
 * isso pede o nível Básico. O cabeçalho `developer-token` só vai se a
 * variável existir.
 */

const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";

/**
 * A versão da API vai numa variável porque o Google **aposenta versões a cada
 * ~3 meses** e uma chamada para versão morta responde 404 — que lê como
 * "endpoint errado" e manda quem for investigar para o lugar errado. A v18
 * (padrão até 09/11/2026) já tinha morrido.
 */
const VERSAO = process.env.GOOGLE_ADS_API_VERSION || "v25";

const BASE = `https://googleads.googleapis.com/${VERSAO}`;

const DATA_MANAGER = "https://datamanager.googleapis.com/v1";

/*
 * O client OAuth do Google Ads é SEPARADO do da Agenda (ver o
 * `GoogleAdsConnectService`). A troca do refresh token tem de usar o MESMO
 * client que o emitiu: até 09/11/2026 a conexão usava `GOOGLE_ADS_CLIENT_ID`
 * e a renovação usava `GOOGLE_CLIENT_ID` (o da Agenda) — com os dois clients
 * separados, toda renovação falharia com `unauthorized_client`.
 */
export const clienteOAuthId = (): string | undefined =>
  process.env.GOOGLE_ADS_CLIENT_ID || process.env.GOOGLE_CLIENT_ID;
export const clienteOAuthSegredo = (): string | undefined =>
  process.env.GOOGLE_ADS_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET;

/** O MCC da agência (só dígitos), por onde as contas dos clientes são acessadas. */
export const mccDaAgencia = (): string =>
  soDigitos(process.env.GOOGLE_ADS_MCC_ID);

export const googleAdsConfigurado = (): boolean =>
  Boolean(clienteOAuthId() && clienteOAuthSegredo());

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
      client_id: String(clienteOAuthId()),
      client_secret: String(clienteOAuthSegredo()),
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
    "Content-Type": "application/json"
  };
  if (process.env.GOOGLE_ADS_DEVELOPER_TOKEN) {
    h["developer-token"] = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  }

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
  /** Valida e não grava (`validateOnly` da Data Manager). */
  soValidar?: boolean;
}

const contaGoogleAds = (id: string) => ({
  accountType: "GOOGLE_ADS",
  accountId: soDigitos(id)
});

/**
 * Monta o corpo do `events:ingest` (Data Manager API). Separado para o teste
 * conferir o formato sem rede.
 */
export const corpoDoEnvio = (e: Omit<EnvioDeConversao, "accessToken">) => ({
  destinations: [
    {
      operatingAccount: contaGoogleAds(e.customerId),
      // A conta do cliente é acessada PELO MCC: sem o `loginAccount`, o Google
      // responde PERMISSION_DENIED mesmo com o token certo.
      ...(soDigitos(e.loginCustomerId)
        ? { loginAccount: contaGoogleAds(String(e.loginCustomerId)) }
        : {}),
      // Na Data Manager a ação de conversão é o "destino do produto".
      productDestinationId: String(e.conversionActionId)
    }
  ],
  events: [
    {
      adIdentifiers: { gclid: e.gclid },
      // RFC 3339; aqui o "Z" do ISO vale (era a API antiga que exigia
      // `yyyy-MM-dd HH:mm:ss+HH:mm`).
      eventTimestamp: new Date(e.quando).toISOString(),
      conversionValue: Number(e.valor),
      currency: e.moeda || "BRL",
      // O Google deduplica por transação. É uma SEGUNDA rede de proteção — a
      // nossa continua sendo o `conversionSentAt`.
      transactionId: e.orderId,
      eventSource: process.env.GOOGLE_ADS_EVENT_SOURCE || "WEB"
    }
  ],
  ...(e.soValidar ? { validateOnly: true } : {})
});

/**
 * Envia a conversão pela Data Manager API.
 *
 * A resposta é só o `requestId`: o processamento é ASSÍNCRONO, e a recusa de
 * um gclid (expirado, de outra conta) só aparece no `requestStatus:retrieve`,
 * ~30 min depois. Por isso o `requestId` é guardado na credencial e a tela tem
 * "conferir o último envio" — sem isso, "enviado" seria só "o Google recebeu".
 */
export const enviarConversao = async (
  envio: EnvioDeConversao
): Promise<{ ok: boolean; erro?: string; requestId?: string }> => {
  const { accessToken, ...resto } = envio;

  const { data } = await axios.post(
    `${DATA_MANAGER}/events:ingest`,
    corpoDoEnvio(resto),
    { headers: cabecalhosDataManager(accessToken) }
  );

  if (!envio.soValidar && !data?.requestId) {
    return { ok: false, erro: "o Google aceitou a chamada e não devolveu o número do envio" };
  }

  return { ok: true, requestId: data?.requestId };
};

const cabecalhosDataManager = (accessToken: string) => {
  const h: any = {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json"
  };
  // Os exemplos do Google mandam o projeto que paga a cota. Opcional: com
  // client OAuth o projeto já vem dele.
  if (process.env.GOOGLE_ADS_PROJECT_ID) {
    h["x-goog-user-project"] = process.env.GOOGLE_ADS_PROJECT_ID;
  }
  return h;
};

export type SituacaoDoEnvio = {
  status: string;
  /** Motivos de recusa por linha, já em português quando reconhecidos. */
  erros: string[];
};

const MOTIVO_DO_PROCESSAMENTO: Record<string, string> = {
  PROCESSING_ERROR_REASON_EXPIRED_CLICK:
    "o clique passou da janela do Google (90 dias ou a janela da ação de conversão)",
  PROCESSING_ERROR_REASON_CONVERSION_PRECEDES_CLICK:
    "a data da venda é anterior à do clique",
  PROCESSING_ERROR_REASON_INVALID_GCLID:
    "o Google não reconheceu este clique (gclid) — pode ser de outra conta de anúncios",
  PROCESSING_ERROR_REASON_DUPLICATE_GCLID:
    "este clique já tinha uma conversão registrada"
};

/** Lê o resultado assíncrono de um envio (`requestStatus:retrieve`). */
export const consultarEnvio = async (
  accessToken: string,
  requestId: string
): Promise<SituacaoDoEnvio> => {
  const { data } = await axios.get(`${DATA_MANAGER}/requestStatus:retrieve`, {
    params: { requestId },
    headers: cabecalhosDataManager(accessToken)
  });

  const destinos: any[] = data?.requestStatusPerDestination || [];
  const status = destinos[0]?.requestStatus || "REQUEST_STATUS_UNKNOWN";
  const erros = destinos.flatMap((d: any) =>
    (d?.errorInfo?.errorCounts || []).map(
      (c: any) => MOTIVO_DO_PROCESSAMENTO[c?.reason] || String(c?.reason || "")
    )
  );

  return { status, erros: erros.filter(Boolean) };
};

export type StatusDoVinculo =
  | "ACTIVE"
  | "PENDING"
  | "REFUSED"
  | "CANCELED"
  | "INACTIVE"
  | null;

/**
 * Situação do vínculo entre o MCC da agência e a conta do cliente. `null` =
 * nunca houve convite. Leitura — o nível Exploração permite.
 */
export const statusDoVinculo = async (
  accessToken: string,
  mcc: string,
  customerId: string
): Promise<StatusDoVinculo> => {
  const cid = soDigitos(customerId);
  const query = `
    SELECT customer_client_link.client_customer,
           customer_client_link.status
      FROM customer_client_link
     WHERE customer_client_link.client_customer = 'customers/${cid}'
  `;
  const { data } = await axios.post(
    `${BASE}/customers/${soDigitos(mcc)}/googleAds:search`,
    { query },
    { headers: cabecalhos(accessToken, mcc) }
  );
  const estados: string[] = (data?.results || []).map(
    (r: any) => r.customerClientLink?.status
  );
  // Pode haver histórico (um convite cancelado e outro ativo): o ativo vence,
  // depois o pendente.
  for (const s of ["ACTIVE", "PENDING", "REFUSED", "CANCELED", "INACTIVE"]) {
    if (estados.includes(s)) return s as StatusDoVinculo;
  }
  return null;
};

/** Nome da conta do cliente, para a tela mostrar QUAL conta foi escolhida. */
export const nomeDaConta = async (
  accessToken: string,
  mcc: string | null,
  customerId: string
): Promise<string | null> => {
  const { data } = await axios.post(
    `${BASE}/customers/${soDigitos(customerId)}/googleAds:search`,
    { query: "SELECT customer.descriptive_name FROM customer LIMIT 1" },
    { headers: cabecalhos(accessToken, mcc) }
  );
  return data?.results?.[0]?.customer?.descriptiveName || null;
};

/** A API recusou o método por causa do nível de acesso do projeto. */
export const recusadoPeloNivelDeAcesso = (err: any): boolean => {
  const bruto = JSON.stringify(err?.response?.data || err?.message || "");
  return /explorer access|DEVELOPER_TOKEN_NOT_APPROVED|basic or standard access/i.test(bruto);
};

/**
 * Convida a conta do cliente para o MCC. Exige nível Básico do projeto — no
 * Exploração o Google recusa, e quem chama mostra o passo a passo para o
 * cliente pedir o vínculo pelo lado dele (`recusadoPeloNivelDeAcesso`).
 */
export const convidarParaOMcc = async (
  accessToken: string,
  mcc: string,
  customerId: string
): Promise<void> => {
  await axios.post(
    `${BASE}/customers/${soDigitos(mcc)}/customerClientLinks:mutate`,
    {
      operation: {
        create: {
          clientCustomer: `customers/${soDigitos(customerId)}`,
          status: "PENDING"
        }
      }
    },
    { headers: cabecalhos(accessToken, mcc) }
  );
};

export const NOME_DA_ACAO = "Venda no CRM";

/**
 * Cria a ação "Venda no CRM" (Importar de cliques) na conta do cliente e
 * devolve o id. Se ela conta como conversão principal ou secundária no lance
 * é decisão de quem cuida da campanha — ajusta-se no painel do Google Ads.
 */
export const criarAcaoDeConversao = async (
  accessToken: string,
  customerId: string,
  loginCustomerId: string | null,
  moeda = "BRL"
): Promise<{ id: string; name: string }> => {
  const cid = soDigitos(customerId);
  const { data } = await axios.post(
    `${BASE}/customers/${cid}/conversionActions:mutate`,
    {
      operations: [
        {
          create: {
            name: NOME_DA_ACAO,
            type: "UPLOAD_CLICKS",
            category: "PURCHASE",
            status: "ENABLED",
            valueSettings: {
              defaultValue: 0,
              alwaysUseDefaultValue: false,
              defaultCurrencyCode: moeda
            }
          }
        }
      ]
    },
    { headers: cabecalhos(accessToken, loginCustomerId) }
  );
  const recurso: string = data?.results?.[0]?.resourceName || "";
  const id = recurso.split("/").pop() || "";
  if (!id) throw new Error("o Google não devolveu a ação criada");
  return { id, name: NOME_DA_ACAO };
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
  if (/explorer access|DEVELOPER_TOKEN_NOT_APPROVED/i.test(bruto)) {
    return "o nível de acesso do projeto no Google (Exploração) não permite esta operação — ela pede o nível Básico.";
  }
  if (bruto.includes("CUSTOMER_NOT_ALLOWLISTED")) {
    return "o Google não aceita mais este jeito de enviar conversão para integração nova (precisa ser pela Data Manager API).";
  }
  if (bruto.includes("DUPLICATE_CONVERSION_ACTION_NAME") || bruto.includes("DUPLICATE_NAME")) {
    return 'já existe uma ação de conversão chamada "Venda no CRM" nesta conta — escolha ela na lista.';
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
