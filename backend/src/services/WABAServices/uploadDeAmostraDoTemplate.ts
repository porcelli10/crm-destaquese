import axios from "axios";
import fs from "fs";
import AppError from "../../errors/AppError";

/**
 * Sobe o arquivo de AMOSTRA do cabeçalho do template e devolve o `header_handle`.
 *
 * É a Resumable Upload API da Meta, em dois passos, e ela não é a API de mídia
 * de mensagem: o handle daqui só serve para CRIAR template, e o token é o do
 * **APP** (`APP_ID|APP_SECRET`), não o da conexão. Foi o que travava criar
 * template com foto/vídeo pelo CRM — o endpoint de criação já aceitava o
 * componente, mas ninguém sabia produzir o handle.
 *
 * O app é o mesmo do embedded signup (`FACEBOOK_APP_ID`), que já está
 * configurado; não há permissão nova nem App Review envolvido.
 */

const GRAPH_BASE = "https://graph.facebook.com";

const versao = (): string => process.env.FACEBOOK_GRAPH_VERSION || "v21.0";

/** Token de app (`APP_ID|APP_SECRET`) — sem ele não há upload. */
const tokenDoApp = (): string => {
  const appId = process.env.FACEBOOK_APP_ID;
  const appSecret = process.env.FACEBOOK_APP_SECRET;
  if (!appId || !appSecret) {
    throw new AppError(
      "Upload de mídia do template não configurado: defina FACEBOOK_APP_ID e FACEBOOK_APP_SECRET no backend.",
      400
    );
  }
  return `${appId}|${appSecret}`;
};

interface Params {
  /** caminho do arquivo já gravado em `public/` pelo multer */
  caminho: string;
  mimetype: string;
  tamanho: number;
}

/**
 * Passo 1: abre a sessão (`/{APP_ID}/uploads`) — a Meta devolve `upload:...`.
 * Passo 2: manda os bytes para a sessão com `file_offset: 0` — devolve `{ h }`.
 *
 * O `Authorization` do passo 2 é `OAuth <token>` (não `Bearer`): é a exigência
 * da Resumable Upload API, e com `Bearer` a chamada volta 400 sem explicar.
 */
const uploadDeAmostraDoTemplate = async ({
  caminho,
  mimetype,
  tamanho
}: Params): Promise<string> => {
  const token = tokenDoApp();
  const appId = process.env.FACEBOOK_APP_ID;
  const nome = caminho.split(/[\\/]/).pop() || "amostra";

  const { data: sessao } = await axios.post(
    `${GRAPH_BASE}/${versao()}/${appId}/uploads`,
    null,
    {
      params: {
        file_name: nome,
        file_length: tamanho,
        file_type: mimetype,
        access_token: token
      }
    }
  );

  const sessaoId = sessao?.id;
  if (!sessaoId) {
    throw new AppError("A Meta não devolveu a sessão de upload do arquivo.");
  }

  const bytes = fs.readFileSync(caminho);
  const { data: enviado } = await axios.post(
    `${GRAPH_BASE}/${versao()}/${sessaoId}`,
    bytes,
    {
      headers: {
        Authorization: `OAuth ${token}`,
        file_offset: "0",
        "Content-Type": "application/octet-stream"
      },
      maxBodyLength: Infinity,
      maxContentLength: Infinity
    }
  );

  const handle = enviado?.h;
  if (!handle) {
    throw new AppError("A Meta não devolveu o handle do arquivo enviado.");
  }
  return handle;
};

export default uploadDeAmostraDoTemplate;
