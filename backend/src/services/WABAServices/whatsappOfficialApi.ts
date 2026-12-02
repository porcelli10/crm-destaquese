import axios from "axios";
import Whatsapp from "../../models/Whatsapp";
import { mimetypeDaMeta } from "../../helpers/mimetypeDaMeta";
import { logger } from "../../utils/logger";

/**
 * Cliente HTTP para a API Oficial do WhatsApp (Meta Cloud API / Graph API).
 * Toda comunicação usa as credenciais armazenadas na própria conexão (Whatsapp),
 * permitindo múltiplas contas oficiais por empresa.
 */

const GRAPH_BASE = "https://graph.facebook.com";

const getApiVersion = (whatsapp: Whatsapp): string =>
  whatsapp.officialApiVersion || "v21.0";

const buildClient = (whatsapp: Whatsapp) => {
  const version = getApiVersion(whatsapp);
  return axios.create({
    baseURL: `${GRAPH_BASE}/${version}`,
    headers: {
      Authorization: `Bearer ${whatsapp.officialAccessToken}`,
      "Content-Type": "application/json"
    },
    timeout: 30000
  });
};

interface SendTextParams {
  whatsapp: Whatsapp;
  to: string;
  body: string;
  /** wamid da mensagem citada, quando a resposta cita alguma. */
  quotedWamid?: string | null;
}

/**
 * Envia uma mensagem de texto. Retorna o wamid (id da mensagem na Meta).
 */
export const sendOfficialText = async ({
  whatsapp,
  to,
  body,
  quotedWamid
}: SendTextParams): Promise<string> => {
  const client = buildClient(whatsapp);
  const enviar = (comPrevia: boolean) =>
    client.post(`/${whatsapp.officialPhoneNumberId}/messages`, {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { preview_url: comPrevia, body },
      /*
       * A CITAÇÃO, para o cliente ver o balão respondido no WhatsApp dele.
       *
       * A Cloud API chama isso de `context`, e ele leva o wamid da mensagem
       * original. Sem ele a resposta chega solta: o atendente clicou em
       * "responder", escolheu a mensagem, e do outro lado ninguém vê a qual
       * delas ele respondeu.
       *
       * Só entra quando existe — mandar `context: undefined` é inofensivo,
       * mas `context: { message_id: undefined }` faz a Meta recusar a
       * mensagem inteira.
       */
      ...(quotedWamid ? { context: { message_id: quotedWamid } } : {})
    });

  let resposta;
  try {
    resposta = await enviar(true);
  } catch (err) {
    if (!deveReenviarSemPrevia(body, err)) throw err;
    /*
     * 131000 com link no texto: a Meta às vezes não consegue montar a prévia
     * do link e recusa a mensagem inteira (Clube do Bronze, 12/11: o link do
     * Google Drive do catálogo passou a falhar sempre, e o mesmo texto sem
     * link saía). Tenta UMA vez sem a prévia; falhando de novo, sobe o erro
     * da segunda tentativa, que é o que vale.
     */
    logger.warn(
      `[oficial] 131000 com link para ${to} (conexão ${whatsapp.id}) — reenviando sem a prévia do link`
    );
    resposta = await enviar(false);
  }

  return resposta?.data?.messages?.[0]?.id;
};

/**
 * Só o 131000 ("Something went wrong") e só texto com link: é o caso em que a
 * prévia pode ser a causa. Outros códigos (janela fechada, número inválido)
 * dariam o mesmo erro de novo, e repetir só atrasaria a resposta na tela.
 *
 * NÃO volte a repetir o 131000 em texto sem link: a Meta às vezes ENTREGA a
 * mensagem mesmo devolvendo esse erro, e cada repetição vira uma cópia no
 * cliente. Power Scooters (13/11): 3 tentativas aqui × 4 chamadas do agente =
 * 12 envios de um balão, 11 com erro, e o cliente recebeu a saudação 4 vezes.
 */
export const deveReenviarSemPrevia = (body: string, err: any): boolean =>
  err?.response?.data?.error?.code === 131000 && /https?:\/\/|www\./i.test(body || "");

interface SendListParams {
  whatsapp: Whatsapp;
  to: string;
  /** O texto da mensagem (até 1.024 caracteres). */
  body: string;
  /** O rótulo do botão que abre a lista (até 20 caracteres). */
  button: string;
  /** Uma seção só: id é o que volta no webhook, title aparece (até 24). */
  rows: { id: string; title: string }[];
}

/**
 * Envia uma lista interativa (o cliente toca numa opção em vez de digitar).
 *
 * NÃO é template: é mensagem de sessão, como o texto, e obedece à mesma janela
 * de 24h. A opção escolhida volta no webhook como `interactive.list_reply`,
 * com o `id` da linha.
 */
export const sendOfficialList = async ({
  whatsapp,
  to,
  body,
  button,
  rows
}: SendListParams): Promise<string> => {
  const client = buildClient(whatsapp);
  const { data } = await client.post(
    `/${whatsapp.officialPhoneNumberId}/messages`,
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "interactive",
      interactive: {
        type: "list",
        body: { text: body },
        action: { button, sections: [{ title: "Sua nota", rows }] }
      }
    }
  );

  return data?.messages?.[0]?.id;
};

interface SendInteractiveParams {
  whatsapp: Whatsapp;
  to: string;
  /** O objeto `interactive` já montado (ver helpers/escolhaInterativa). */
  interactive: Record<string, any>;
  /** wamid da mensagem citada, quando a resposta cita alguma. */
  quotedWamid?: string | null;
}

/**
 * Envia uma mensagem interativa (botões de resposta ou lista). Mensagem de
 * sessão, como o texto: só vale dentro da janela de 24h. Retorna o wamid.
 */
export const sendOfficialInteractive = async ({
  whatsapp,
  to,
  interactive,
  quotedWamid
}: SendInteractiveParams): Promise<string> => {
  const client = buildClient(whatsapp);
  const { data } = await client.post(
    `/${whatsapp.officialPhoneNumberId}/messages`,
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "interactive",
      interactive,
      ...(quotedWamid ? { context: { message_id: quotedWamid } } : {})
    }
  );

  return data?.messages?.[0]?.id;
};

interface SendReactionParams {
  whatsapp: Whatsapp;
  to: string;
  /** O wamid da mensagem que está sendo reagida. */
  messageWamid: string;
  /** Vazio REMOVE a reação — é assim que a Meta modela o "tirar". */
  emoji: string;
}

/**
 * Reage a uma mensagem.
 *
 * A Cloud API trata a reação como uma MENSAGEM de tipo próprio, e não como uma
 * alteração da original — por isso ela sai pelo mesmo `/messages` e devolve um
 * wamid próprio, que não guardamos: o que fica é a linha em `MessageReactions`,
 * colada na mensagem reagida.
 *
 * **Emoji vazio remove a reação.** É a mesma modelagem que chega no webhook, e
 * mantê-la aqui evita um segundo verbo ("desreagir") que a Meta não tem.
 *
 * Como qualquer mensagem enviada pela empresa, ela obedece à JANELA DE 24H:
 * fora dela a Meta recusa, e quem chama traduz o motivo com
 * `motivoDaFalhaNoEnvio`.
 */
export const sendOfficialReaction = async ({
  whatsapp,
  to,
  messageWamid,
  emoji
}: SendReactionParams): Promise<string> => {
  const client = buildClient(whatsapp);
  const { data } = await client.post(
    `/${whatsapp.officialPhoneNumberId}/messages`,
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "reaction",
      reaction: { message_id: messageWamid, emoji }
    }
  );

  return data?.messages?.[0]?.id;
};

interface CreateTemplateParams {
  whatsapp: Whatsapp;
  /** minúsculas, números e _ — a Meta recusa qualquer outra coisa */
  name: string;
  /** UTILITY | MARKETING */
  category: string;
  /** código do idioma, ex: pt_BR */
  language: string;
  /** HEADER/BODY/FOOTER/BUTTONS no formato da Graph API */
  components: any[];
}

/**
 * Cria um message template na WABA. O template nasce PENDING e só pode ser
 * enviado depois que a Meta aprovar — não há como forçar.
 *
 * O endereço é a WABA (officialWabaId), não o phone number id: templates
 * pertencem à conta, e todos os números dela os compartilham.
 */
export const createOfficialTemplate = async ({
  whatsapp,
  name,
  category,
  language,
  components
}: CreateTemplateParams): Promise<any> => {
  const client = buildClient(whatsapp);
  const { data } = await client.post(
    `/${whatsapp.officialWabaId}/message_templates`,
    { name, category, language, components }
  );

  // a Meta devolve { id, status, category }; normalizamos para o formato que o
  // CRM já usa ao listar, para a tela não precisar saber de onde veio.
  return {
    id: data?.id,
    name,
    language,
    category: data?.category || category,
    status: data?.status || "PENDING",
    components
  };
};

/**
 * Edita um template que já existe na WABA (2026-11-03). `POST /{template_id}`
 * com os componentes INTEIROS (a Meta substitui, não mescla). Nome e idioma não
 * mudam; a categoria só vai quando o template não está aprovado (aprovado não
 * troca de categoria). A edição volta o template para revisão.
 *
 * Limites da Meta: aprovado pode ser editado 1 vez a cada 24 h e até 10 vezes
 * em 30 dias.
 */
export const editOfficialTemplate = async ({
  whatsapp,
  templateId,
  components,
  category
}: {
  whatsapp: Whatsapp;
  templateId: string;
  components: any[];
  category?: string;
}): Promise<any> => {
  const client = buildClient(whatsapp);
  const { data } = await client.post(`/${templateId}`, {
    components,
    ...(category ? { category } : {})
  });
  return data;
};

interface SendTemplateParams {
  whatsapp: Whatsapp;
  to: string;
  templateName: string;
  languageCode: string;
  /** componentes opcionais (variáveis do corpo, botões, etc.) */
  components?: any[];
}

/**
 * Lista os message templates aprovados da conta (WABA). Usado para o usuário
 * escolher qual template enviar para iniciar uma conversa.
 */
export const listOfficialTemplates = async (
  whatsapp: Whatsapp
): Promise<any[]> => {
  const version = getApiVersion(whatsapp);
  const { data } = await axios.get(
    `${GRAPH_BASE}/${version}/${whatsapp.officialWabaId}/message_templates`,
    {
      headers: { Authorization: `Bearer ${whatsapp.officialAccessToken}` },
      params: {
        // `rejected_reason` é o que separa "espere" de "conserte" no template da O.S.
        // `quality_score` é o que a tela de Templates mostra ao lado do aprovado:
        // um modelo pausado por qualidade chega como PAUSED, e o score avisa antes.
        fields:
          "id,name,status,language,category,components,rejected_reason,quality_score",
        limit: 200
      },
      timeout: 30000
    }
  );
  return data?.data || [];
};

/**
 * Quanto a Meta COBROU por mensagem, por categoria, num período — para estimar
 * o custo de uma campanha antes do disparo e conferir a tarifa configurada.
 *
 * É a única API de preço da Meta, e ela é HISTÓRICA: só reporta o que já foi
 * entregue. Não existe cotação prévia. `start`/`end` são Unix (segundos).
 * A resposta vai crua para `tarifaDoPricingAnalytics`, que a digere sem assumir
 * a forma exata de cada nó.
 */
export const getPricingAnalytics = async (
  whatsapp: Whatsapp,
  opcoes: { start: number; end: number }
): Promise<any> => {
  const version = getApiVersion(whatsapp);
  const { data } = await axios.get(
    `${GRAPH_BASE}/${version}/${whatsapp.officialWabaId}/pricing_analytics`,
    {
      headers: { Authorization: `Bearer ${whatsapp.officialAccessToken}` },
      params: {
        start: opcoes.start,
        end: opcoes.end,
        granularity: "MONTHLY",
        // Só a categoria interessa: queremos a tarifa por tipo de template, não
        // por país (a operação é Brasil). VOLUME e COST são o que divide.
        dimensions: "PRICING_CATEGORY",
        metric_types: "VOLUME,COST",
        pricing_categories: "MARKETING,UTILITY,AUTHENTICATION"
      },
      timeout: 30000
    }
  );
  return data;
};

/**
 * Envia uma mensagem de template (message template) aprovado. É o único tipo de
 * mensagem permitido para iniciar uma conversa fora da janela de 24h. Retorna o
 * wamid.
 */
export const sendOfficialTemplate = async ({
  whatsapp,
  to,
  templateName,
  languageCode,
  components
}: SendTemplateParams): Promise<string> => {
  const client = buildClient(whatsapp);

  const template: any = {
    name: templateName,
    language: { code: languageCode }
  };
  if (components && components.length) {
    template.components = components;
  }

  const { data } = await client.post(
    `/${whatsapp.officialPhoneNumberId}/messages`,
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "template",
      template
    }
  );

  return data?.messages?.[0]?.id;
};

interface SendMediaParams {
  whatsapp: Whatsapp;
  to: string;
  /** "image" | "video" | "audio" | "document" */
  type: string;
  /** id de mídia já carregada na Meta (uploadOfficialMedia) */
  mediaId: string;
  caption?: string;
  filename?: string;
  /** nota de voz (a bolinha com a onda) em vez de arquivo de áudio */
  voice?: boolean;
}

/**
 * Envia uma mídia previamente carregada (uploadOfficialMedia). Retorna o wamid.
 */
export const sendOfficialMedia = async ({
  whatsapp,
  to,
  type,
  mediaId,
  caption,
  filename,
  voice
}: SendMediaParams): Promise<string> => {
  const client = buildClient(whatsapp);

  const mediaObject: any = { id: mediaId };
  // Caption é suportada apenas em image, video e document
  if (caption && type !== "audio") {
    mediaObject.caption = caption;
  }
  if (type === "document" && filename) {
    mediaObject.filename = filename;
  }
  // Sem isto o Ogg/Opus chega como arquivo de áudio: é o "voice" que dá a
  // bolinha com a onda, o download automático e a transcrição.
  if (type === "audio" && voice) {
    mediaObject.voice = true;
  }

  const { data } = await client.post(
    `/${whatsapp.officialPhoneNumberId}/messages`,
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type,
      [type]: mediaObject
    }
  );

  return data?.messages?.[0]?.id;
};

interface UploadMediaParams {
  whatsapp: Whatsapp;
  fileBuffer: Buffer;
  mimetype: string;
  filename: string;
}

/**
 * Faz upload de um arquivo para a Meta e retorna o media id, que pode então
 * ser enviado com sendOfficialMedia.
 */
export const uploadOfficialMedia = async ({
  whatsapp,
  fileBuffer,
  mimetype,
  filename
}: UploadMediaParams): Promise<string> => {
  // Upload usa multipart/form-data, então montamos o client manualmente
  const version = getApiVersion(whatsapp);
  const FormData = require("form-data");
  // A Meta compara a string exata contra a lista dela: "audio/mp3" (o que o
  // gravador do painel produz) é recusado, "audio/mpeg" é o mesmo arquivo e
  // passa. Ver helpers/mimetypeDaMeta.
  const tipo = mimetypeDaMeta(mimetype);
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("file", fileBuffer, { filename, contentType: tipo });
  form.append("type", tipo);

  const { data } = await axios.post(
    `${GRAPH_BASE}/${version}/${whatsapp.officialPhoneNumberId}/media`,
    form,
    {
      headers: {
        ...form.getHeaders(),
        Authorization: `Bearer ${whatsapp.officialAccessToken}`
      },
      maxBodyLength: Infinity,
      timeout: 60000
    }
  );

  return data?.id;
};

/**
 * Resolve a URL temporária de download de uma mídia recebida (a partir do media id).
 */
export const getOfficialMediaUrl = async (
  whatsapp: Whatsapp,
  mediaId: string
): Promise<{ url: string; mimeType: string }> => {
  const client = buildClient(whatsapp);
  const { data } = await client.get(`/${mediaId}`);
  return { url: data?.url, mimeType: data?.mime_type };
};

/**
 * Baixa o conteúdo binário de uma mídia recebida. A URL exige o header de
 * autorização da própria conexão.
 */
/**
 * Pede à Meta a sincronização dos dados do app WhatsApp Business
 * (Coexistência): os contatos (`smb_app_state_sync`) ou o histórico de
 * mensagens (`history`).
 *
 * O resultado NÃO vem nesta resposta — ela só confirma que o pedido foi
 * aceito. Os dados chegam depois, por webhook, nos fields de mesmo nome, e só
 * se o cliente tiver aprovado o compartilhamento na tela do Embedded Signup.
 *
 * Só pode ser pedido **uma vez** por onboarding, e só dentro das **24h**
 * seguintes a ele. Por isso quem chama grava o estado antes de perguntar de
 * novo: um segundo pedido não devolve o que o primeiro perdeu.
 */
export const requestSmbAppData = async (
  whatsapp: Whatsapp,
  syncType: "smb_app_state_sync" | "history"
): Promise<void> => {
  const client = buildClient(whatsapp);
  await client.post(`/${whatsapp.officialPhoneNumberId}/smb_app_data`, {
    messaging_product: "whatsapp",
    sync_type: syncType
  });
};

export const downloadOfficialMedia = async (
  whatsapp: Whatsapp,
  mediaUrl: string
): Promise<Buffer> => {
  const { data } = await axios.get(mediaUrl, {
    headers: { Authorization: `Bearer ${whatsapp.officialAccessToken}` },
    responseType: "arraybuffer",
    timeout: 60000
  });
  return Buffer.from(data);
};

// Removido em 2026-07-27: markOfficialMessageRead (POST status: "read").
// Em Coexistência o read receipt sincronizava com o app do celular e zerava o
// contador de não-lidas da conversa antes de alguém atender. Ver comentário em
// HandleOfficialWebhook.ts, no processamento de `value.messages`.

interface SendLocationParams {
  whatsapp: Whatsapp;
  to: string;
  latitude: number;
  longitude: number;
  /** Nome do lugar; opcional para a Meta. */
  name?: string;
  /** Endereço por extenso; opcional para a Meta. */
  address?: string;
}

/**
 * Envia uma LOCALIZAÇÃO. Retorna o wamid.
 *
 * Até 2026-08-31 o CRM nunca enviou este tipo: as 523 localizações "enviadas"
 * medidas em produção são eco do celular do atendente (436) ou um link do
 * Google Maps colado no campo de texto. A diferença para o cliente é grande —
 * o link chega como um link, e a localização chega como o card navegável do
 * WhatsApp, que abre no mapa do aparelho dele.
 *
 * `latitude` e `longitude` vão como NÚMERO, não string: a Meta recusa a string
 * com `(#100) Param location[latitude] must be a number`.
 *
 * `name` e `address` só entram quando existem. Mandar `name: undefined` é
 * inofensivo, mas string vazia faz a Meta gravar um nome vazio no card do
 * cliente — e aí ele vê um card sem título em vez de um card com o endereço.
 */
/**
 * Cartão de contato (`type: "contacts"`). Retorna o wamid. O `contacts` vem
 * pronto de helpers/cartaoDeContato (contatosDaCloudApi).
 */
export const sendOfficialContacts = async ({
  whatsapp,
  to,
  contacts
}: {
  whatsapp: Whatsapp;
  to: string;
  contacts: any[];
}): Promise<string> => {
  const client = buildClient(whatsapp);
  const { data } = await client.post(`/${whatsapp.officialPhoneNumberId}/messages`, {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "contacts",
    contacts
  });
  return data?.messages?.[0]?.id;
};

export const sendOfficialLocation = async ({
  whatsapp,
  to,
  latitude,
  longitude,
  name,
  address
}: SendLocationParams): Promise<string> => {
  const client = buildClient(whatsapp);
  const { data } = await client.post(
    `/${whatsapp.officialPhoneNumberId}/messages`,
    {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "location",
      location: {
        latitude,
        longitude,
        ...(name ? { name } : {}),
        ...(address ? { address } : {})
      }
    }
  );

  return data?.messages?.[0]?.id;
};

/**
 * O `header_handle` de um template com cabeçalho de MÍDIA.
 *
 * ## Por que não é o `uploadOfficialMedia`
 *
 * São duas APIs diferentes, e confundi-las custa uma tarde. O
 * `uploadOfficialMedia` devolve um **media id**, que serve para ENVIAR uma
 * mensagem. A criação de um template com header de mídia exige um **handle**, e
 * ele só sai da **Resumable Upload API** — um endereço, um verbo e um token
 * diferentes. Mandar um media id no `example.header_handle` faz a Meta recusar o
 * template com um erro que não menciona nada disso.
 *
 * São dois passos:
 *
 * 1. `POST /{app-id}/uploads` abre a sessão e devolve `upload:<id>`;
 * 2. `POST /{session-id}` com o binário e `file_offset: 0` devolve `{ h }`.
 *
 * ## O token é o do APP, não o da conexão
 *
 * A sessão de upload pertence ao app (`FACEBOOK_APP_ID|FACEBOOK_APP_SECRET`), não
 * à WABA do cliente — o handle é um artefato de revisão, não uma mídia da conta.
 * As duas variáveis já existem no backend por causa das conversões da Meta.
 *
 * O `Authorization` do passo 2 usa o esquema **`OAuth`**, não `Bearer`. Está
 * assim na doc da Resumable Upload e é o tipo de detalhe que devolve 401 sem
 * dizer por quê.
 */
export const uploadHandleParaTemplate = async ({
  whatsapp,
  fileBuffer,
  mimetype,
  filename
}: UploadMediaParams): Promise<string> => {
  const appId = process.env.FACEBOOK_APP_ID;
  const appSecret = process.env.FACEBOOK_APP_SECRET;

  if (!appId || !appSecret) {
    throw new Error(
      "Criar template com anexo exige FACEBOOK_APP_ID e FACEBOOK_APP_SECRET no backend."
    );
  }

  const version = getApiVersion(whatsapp);
  const appToken = `${appId}|${appSecret}`;

  const { data: sessao } = await axios.post(
    `${GRAPH_BASE}/${version}/${appId}/uploads`,
    null,
    {
      params: {
        file_name: filename,
        file_length: fileBuffer.length,
        file_type: mimetypeDaMeta(mimetype),
        access_token: appToken
      },
      timeout: 30000
    }
  );

  const sessionId = sessao?.id;

  if (!sessionId) {
    throw new Error("A Meta não devolveu a sessão de upload do anexo.");
  }

  const { data: enviado } = await axios.post(
    `${GRAPH_BASE}/${version}/${sessionId}`,
    fileBuffer,
    {
      headers: {
        Authorization: `OAuth ${appToken}`,
        file_offset: "0",
        "Content-Type": "application/octet-stream"
      },
      maxBodyLength: Infinity,
      timeout: 60000
    }
  );

  if (!enviado?.h) {
    throw new Error("A Meta não devolveu o handle do anexo do template.");
  }

  return enviado.h;
};
