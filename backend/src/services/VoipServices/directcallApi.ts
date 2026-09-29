import axios from "axios";

/**
 * O único ponto que fala com a API da Directcall.
 *
 * Documentação: https://docs.api.directcall.com.br/wiki/spaces/cloudapi/overview
 *
 * - `POST /request_token` (`client_id`, `client_secret`) → `access_token`,
 *   válido por **1 hora**;
 * - `POST /voz/call` (`origem`, `destino`, `gravar`, `access_token`) → liga
 *   primeiro para a ORIGEM e, quando ela atende, para o destino. Devolve
 *   `callerid`;
 * - `POST /voz/add-callback` (`url`) → cadastra, POR CONTA, o endereço que
 *   recebe os avisos de status (POST em JSON);
 * - `POST /extrato/list` (`dataInicial`, `dataFinal` em `YmdHis`, `callerid`)
 *   → duração, custo e `gravacao_link` (90 dias).
 *
 * Os parâmetros vão como formulário (`x-www-form-urlencoded`), que é o que os
 * exemplos em PHP da documentação fazem.
 */

const BASE = process.env.DIRECTCALL_API_URL || "https://api.directcallsoft.com";
const TIMEOUT = 15000;

export class ErroDaDirectcall extends Error {
  constructor(message: string, public codigo?: string) {
    super(message);
  }
}

const detalhe = (err: any): string => {
  const status = err?.response?.status;
  const corpo = err?.response?.data;
  if (corpo?.msg) return String(corpo.msg);
  if (corpo?.error_description) return String(corpo.error_description);
  if (corpo?.error) return String(corpo.error);
  if (status === 401 || status === 403) {
    return "A Directcall recusou a credencial. Confira o client_id e o client_secret.";
  }
  if (typeof corpo === "string" && corpo.trim()) return corpo.trim().slice(0, 300);
  return err?.message || String(err);
};

const post = async (caminho: string, params: Record<string, any>): Promise<any> => {
  const corpo = new URLSearchParams();
  Object.entries({ format: "json", ...params }).forEach(([k, v]) => {
    if (v !== undefined && v !== null) corpo.append(k, String(v));
  });

  let data: any;
  try {
    ({ data } = await axios.post(`${BASE}${caminho}`, corpo.toString(), {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      timeout: TIMEOUT
    }));
  } catch (err: any) {
    throw new ErroDaDirectcall(detalhe(err));
  }

  /*
   * HTTP 200 NÃO quer dizer que deu certo — a regra que este projeto aprendeu
   * com três provedores de mensagem. A Directcall responde `status` e `codigo`
   * no corpo; `codigo` "000" é o sucesso da documentação.
   */
  if (data && typeof data === "object") {
    const status = String(data.status ?? "").toLowerCase();
    if (status && status !== "ok") {
      throw new ErroDaDirectcall(
        String(data.msg || data.mensagem || `a Directcall respondeu ${status}`),
        data.codigo
      );
    }
  }
  return data;
};

/*
 * O token vale 1 hora. Guardado por credencial, com 5 minutos de folga: sem
 * isso, cada clique em Ligar custaria uma ida a mais à Directcall.
 */
const tokens = new Map<string, { token: string; expira: number }>();

export const esquecerToken = (clientId: string): void => {
  tokens.delete(clientId);
};

export const pedirToken = async (
  clientId: string,
  clientSecret: string,
  { forcar = false } = {}
): Promise<string> => {
  const guardado = tokens.get(clientId);
  if (!forcar && guardado && guardado.expira > Date.now()) return guardado.token;

  const data = await post("/request_token", {
    client_id: clientId,
    client_secret: clientSecret
  });

  const token = data?.access_token;
  if (!token) {
    throw new ErroDaDirectcall(
      "A Directcall não devolveu token. Confira o client_id e o client_secret."
    );
  }

  tokens.set(clientId, { token, expira: Date.now() + 55 * 60 * 1000 });
  return token;
};

interface Credencial {
  clientId: string;
  clientSecret: string;
}

/**
 * Chama com o token guardado e, se ele for recusado, pede um novo UMA vez.
 * O cache vive na memória do processo: durante um deploy start-first existem
 * dois backends, e o token de um não é problema para o outro.
 */
const comToken = async <T>(
  cred: Credencial,
  fn: (token: string) => Promise<T>
): Promise<T> => {
  const token = await pedirToken(cred.clientId, cred.clientSecret);
  try {
    return await fn(token);
  } catch (err: any) {
    if (!/token/i.test(String(err?.message || ""))) throw err;
    const novo = await pedirToken(cred.clientId, cred.clientSecret, {
      forcar: true
    });
    return fn(novo);
  }
};

export const ligar = async (
  cred: Credencial,
  { origem, destino, gravar }: { origem: string; destino: string; gravar: boolean }
): Promise<{ callerid: string; msg: string | null }> =>
  comToken(cred, async access_token => {
    const data = await post("/voz/call", {
      access_token,
      origem,
      destino,
      gravar: gravar ? "s" : "n"
    });
    const callerid = data?.callerid;
    if (!callerid) {
      throw new ErroDaDirectcall(
        String(data?.msg || "A Directcall não devolveu o identificador da ligação.")
      );
    }
    return { callerid: String(callerid), msg: data?.msg || null };
  });

export const cadastrarCallback = async (
  cred: Credencial,
  url: string
): Promise<string | null> =>
  comToken(cred, async access_token => {
    const data = await post("/voz/add-callback", { access_token, url });
    return data?.code ? String(data.code) : null;
  });

export const removerCallback = async (
  cred: Credencial,
  code: string
): Promise<void> =>
  comToken(cred, async access_token => {
    await post("/voz/remove-callback", { access_token, code });
  });

export interface DetalheDaLigacao {
  durationSec: number | null;
  cost: number | null;
  recordingUrl: string | null;
}

/**
 * Procura a lista de ligações em qualquer lugar da resposta. O formato exato
 * do envelope não está na documentação pública — o que ela garante são os
 * campos de cada registro (`callerid`, `duracao`, `custo`, `gravacao_link`).
 */
const acharRegistros = (data: any): any[] => {
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object") {
    for (const v of Object.values(data)) {
      const achados = acharRegistros(v);
      if (achados.length && achados.some(r => r && typeof r === "object")) {
        return achados;
      }
    }
  }
  return [];
};

const numero = (v: any): number | null => {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

export const detalheDaLigacao = async (
  cred: Credencial,
  { callerid, de, ate }: { callerid: string; de: string; ate: string }
): Promise<DetalheDaLigacao | null> =>
  comToken(cred, async access_token => {
    const data = await post("/extrato/list", {
      access_token,
      dataInicial: de,
      dataFinal: ate,
      callerid
    });

    const registro =
      acharRegistros(data).find(r => String(r?.callerid || "") === callerid) ||
      null;
    if (!registro) return null;

    const duracao = numero(registro.duracao);
    return {
      durationSec: duracao === null ? null : Math.round(duracao),
      cost: numero(registro.custo),
      recordingUrl: registro.gravacao_link ? String(registro.gravacao_link) : null
    };
  });
