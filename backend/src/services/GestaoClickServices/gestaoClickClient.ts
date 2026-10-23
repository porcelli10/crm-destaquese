import axios from "axios";
import GestaoClickIntegration from "../../models/GestaoClickIntegration";
import { decifrar } from "../../helpers/segredoDeIntegracao";

/**
 * A API do GestãoClick (Betel). Autenticação por DOIS cabeçalhos,
 * `access-token` e `secret-access-token`, gerados no painel deles em
 * Configurações › Integrações › API.
 *
 * A resposta traz `code`/`status` no corpo, e o HTTP pode vir 200 com
 * `status: "error"` — é o corpo que decide (ver "HTTP 200 não é entrega" no
 * CLAUDE.md, mesma família de provedor).
 */
export const BASE_PADRAO = "https://api.beteltecnologia.com";

/** Tira a barra final; sem esquema, ganha `https://`. */
export const normalizarBaseUrl = (valor: string): string => {
  const limpo = String(valor || "").trim().replace(/\/+$/, "");
  if (!limpo) return "";
  return /^https?:\/\//i.test(limpo) ? limpo : `https://${limpo}`;
};

/** A ferramenta do agente desiste em 12 s; a busca pode fazer várias idas. */
const TEMPO_LIMITE_MS = 8000;

export const chamarGestaoClick = async (
  integracao: GestaoClickIntegration,
  metodo: "get" | "post" | "put",
  caminho: string,
  { params, body }: { params?: Record<string, any>; body?: any } = {}
): Promise<any> => {
  const segredo = decifrar(integracao.secretToken);
  if (!segredo) {
    throw new Error(
      "Não foi possível ler o secret token guardado. Salve a integração do GestãoClick de novo."
    );
  }

  try {
    const { data: bruto } = await axios.request({
      method: metodo,
      url: `${normalizarBaseUrl(integracao.baseUrl)}/${caminho.replace(/^\/+/, "")}`,
      params,
      data: body,
      timeout: TEMPO_LIMITE_MS,
      headers: {
        "access-token": integracao.accessToken,
        "secret-access-token": segredo,
        "Content-Type": "application/json"
      }
    });

    const data = jsonDaResposta(bruto);

    if (data && typeof data === "object" && String(data.status).toLowerCase() === "error") {
      throw new Error(motivoDoErro(data));
    }

    if (typeof data === "string") {
      // Endereço errado costuma devolver uma página HTML com 200.
      throw new Error(
        "O GestãoClick respondeu algo que não é a API (confira o endereço da API)."
      );
    }

    return data;
  } catch (err: any) {
    if (err?.response) {
      const st = err.response.status;
      if (st === 401 || st === 403) {
        throw new Error("O GestãoClick recusou os tokens (access-token / secret-access-token).");
      }
      throw new Error(`GestãoClick respondeu ${st}: ${motivoDoErro(jsonDaResposta(err.response.data))}`);
    }
    throw err;
  }
};

/**
 * O GestãoClick (CakePHP) imprime avisos PHP em HTML ANTES do JSON quando o
 * pedido tem campo faltando — medido em 2026-10-20 num POST de O.S. sem
 * `cliente_id`: um `<pre class="cake-error">` inteiro e, no fim, o
 * `{"code":400,"status":"error","message":"É necessário informar o cliente_id"}`.
 * Sem isto a resposta era lida como "não é a API" e o motivo real se perdia.
 */
export const jsonDaResposta = (bruto: any): any => {
  if (typeof bruto !== "string") return bruto;
  const inicio = bruto.lastIndexOf('{"code"');
  const alvo = inicio >= 0 ? bruto.slice(inicio) : bruto.trim();
  if (!alvo.startsWith("{")) return bruto;
  try {
    return JSON.parse(alvo);
  } catch {
    return bruto;
  }
};

const motivoDoErro = (data: any): string => {
  if (!data) return "sem detalhe";
  if (typeof data === "string") return data.slice(0, 200);
  const d = data.data;
  if (typeof d === "string") return d;
  if (d && typeof d === "object") {
    const partes = Object.values(d)
      .flat()
      .filter(v => typeof v === "string");
    if (partes.length) return partes.join(" ");
  }
  return String(data.message || data.mensagem || JSON.stringify(data).slice(0, 200));
};

/**
 * Anexa um arquivo à O.S. — `POST ordens_servicos/{id}/anexos`, multipart com
 * o campo `arquivo`. NÃO está na documentação: achado em 2026-10-23 pela
 * própria mensagem de erro da API ("Envie o arquivo no campo \"arquivo\",
 * como multipart/form-data"); `anexos` no corpo do POST/PUT da O.S. é
 * ignorado calado. Testado na O.S. 19871 da Rei do Celular (201, aparece em
 * `anexos` da O.S.).
 */
export const anexarNaOs = async (
  integracao: GestaoClickIntegration,
  osId: string,
  arquivo: Buffer,
  nome: string
): Promise<boolean> => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const FormData = require("form-data");
  const form = new FormData();
  form.append("arquivo", arquivo, { filename: nome });
  const { data } = await axios.post(
    `${normalizarBaseUrl(integracao.baseUrl)}/ordens_servicos/${encodeURIComponent(osId)}/anexos`,
    form,
    {
      timeout: TEMPO_LIMITE_MS,
      maxBodyLength: 20 * 1024 * 1024,
      headers: {
        ...form.getHeaders(),
        "access-token": integracao.accessToken,
        "secret-access-token": decifrar(integracao.secretToken)
      }
    }
  );
  const r = jsonDaResposta(data);
  return String(r?.status).toLowerCase() === "success";
};
