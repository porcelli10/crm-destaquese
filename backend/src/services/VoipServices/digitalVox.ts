import axios from "axios";

import {
  dataEHoraDoBrasil,
  instanteDoBrasil,
  mesmoNumero,
  numeroDoProvedor,
  paraDiscagemNacional
} from "../../helpers/ligacaoPeloCrm";
import type {
  CredencialDeVoz,
  LigacaoParaConsulta,
  ProvedorDeVoz,
  ResultadoNoProvedor
} from "./provedorDeVoz";

/**
 * Digital Vox — NextBilling sobre Asterisk. Documentação: três PDFs enviados
 * pela Digital Vox em 2026-09-29 (Click2call, Relatório de Chamadas - CDR,
 * Relatório de Gravação de Chamadas).
 *
 * - **Ligar**: `POST {servidor}/api/click2call/TOKEN/KEY` com (o PDF diz
 *   `/click2call/update/`, mas esse caminho responde 401 AUTH_INVALID)
 *   `{device_id, src, dst}`. Toca primeiro o `src` (ramal/linha IP — ou o
 *   celular, se a conta aceitar) e, quando ele atende, disca o `dst`. Responde
 *   só `OK` ou um código de erro: **não devolve id da ligação**.
 * - **Resultado**: não há webhook. `GET /api/cdr/TOKEN/KEY` lista as
 *   ligações com `calldate`, `destination`, `real_duration` e `total_price`;
 *   a ligação do CRM é achada ali pelo DESTINO e pelo HORÁRIO.
 * - **Gravação**: `GET /api/recording/TOKEN/KEY` lista (com `record_id`), e
 *   `?id_record=N&is_download=1` baixa o áudio. Só abre com a chave — não há
 *   link público, por isso o CRM repassa o áudio sob demanda.
 *
 * O TOKEN fica em `clientId` e a KEY em `clientSecret` (cifrada).
 */

export const SERVIDOR_PADRAO = "https://sip1.digitalvoxtelecom.com.br";
const TIMEOUT = 20000;

/** A janela ao redor do clique em que o registro da ligação é procurado. */
const ANTES_MS = 2 * 60 * 1000;

export const servidorDe = (cred: CredencialDeVoz): string => {
  const bruto = String(cred.serverUrl || "").trim() || SERVIDOR_PADRAO;
  const comEsquema = /^https?:\/\//i.test(bruto) ? bruto : `https://${bruto}`;
  return comEsquema.replace(/\/+$/, "");
};

const endereco = (cred: CredencialDeVoz, recurso: string): string =>
  `${servidorDe(cred)}/api/${recurso}/${encodeURIComponent(
    cred.clientId
  )}/${encodeURIComponent(cred.clientSecret)}`;

/*
 * Os códigos de erro da documentação do click2call, em português para quem
 * clicou. Código desconhecido sai como veio: é mais útil do que uma frase
 * genérica.
 */
const FRASE: Record<string, string> = {
  DEVICE_NOT_FOUND:
    "a linha (device_id) não existe na Digital Vox ou não pertence a esta conta",
  INVALID_SRC:
    "o ramal/celular do atendente foi recusado (vazio ou com caracteres que não são números)",
  MALFORMED_REQUEST: "a Digital Vox não entendeu o pedido",
  AUTH_INVALID: "a Digital Vox recusou o TOKEN ou a KEY da API"
};

const motivo = (data: any): string | null => {
  if (!data || typeof data !== "object") return null;
  const reason = String(data.reason ?? "").trim();
  const erro = String(data.error ?? "").trim();
  // HTTP 200 NÃO é sucesso: o NextBilling responde `error: 1` e `reason` no
  // corpo. `OK` (ou sem reason e error 0) é o único sucesso.
  if ((erro === "" || erro === "0") && (!reason || /^ok$/i.test(reason))) return null;
  return FRASE[reason.toUpperCase()] || reason || "a Digital Vox recusou o pedido";
};

const detalheDoErroHttp = (err: any): string => {
  const status = err?.response?.status;
  const corpo = err?.response?.data;
  const doCorpo = motivo(corpo);
  if (doCorpo) return doCorpo;
  if (status === 401 || status === 403) return FRASE.AUTH_INVALID;
  if (err?.code === "ECONNABORTED") return "a Digital Vox não respondeu a tempo";
  return err?.message || String(err);
};

const listar = async (
  cred: CredencialDeVoz,
  recurso: "cdr" | "recording",
  { de, ate, limit = 100 }: { de: Date; ate: Date; limit?: number }
): Promise<any[]> => {
  const ini = dataEHoraDoBrasil(de);
  const fim = dataEHoraDoBrasil(ate);
  let data: any;
  try {
    ({ data } = await axios.get(endereco(cred, recurso), {
      params: {
        date_ini: ini.dia,
        time_ini: ini.hora,
        date_end: fim.dia,
        time_end: fim.hora,
        start: 0,
        limit
      },
      timeout: TIMEOUT
    }));
  } catch (err: any) {
    throw new Error(detalheDoErroHttp(err));
  }
  const m = motivo(data);
  if (m) throw new Error(m);
  return Array.isArray(data?.data) ? data.data : [];
};

/**
 * O registro desta ligação na lista do provedor: mesmo destino (últimos 8
 * dígitos), a partir de 2 minutos antes do clique, o mais perto do clique.
 */
export const acharRegistro = (
  registros: any[],
  ligacao: LigacaoParaConsulta
): any | null => {
  const desde = ligacao.createdAt.getTime() - ANTES_MS;
  let melhor: any = null;
  let distancia = Infinity;

  for (const r of registros) {
    if (!mesmoNumero(r?.destination, ligacao.destination)) continue;
    const quando = instanteDoBrasil(r?.calldate);
    if (!quando || quando.getTime() < desde) continue;
    const d = Math.abs(quando.getTime() - ligacao.createdAt.getTime());
    if (d < distancia) {
      melhor = r;
      distancia = d;
    }
  }
  return melhor;
};

/*
 * O `duration` do CDR é o tempo COBRADO — mínimo de 30 s: uma ligação de 3 s
 * sai "30" (conferido em 2026-09-29, gravação de 2,6 KB). A duração real sai
 * do tamanho da gravação, um MP3 de taxa fixa 8 kbps (MPEG 2.5, 8 kHz): 1 KB
 * ≈ 1 s. A lista de gravações já traz o tamanho ("2,60 Kb"), sem baixar nada.
 */
const BYTES_POR_SEGUNDO = 8000 / 8;
const UNIDADE: Record<string, number> = { bytes: 1, b: 1, kb: 1024, mb: 1024 * 1024 };

export const segundosDaGravacao = (tamanho: unknown): number | null => {
  const m = String(tamanho ?? "").trim().match(/^([\d.,]+)\s*([a-z]+)$/i);
  if (!m) return null;
  const n = numeroDoProvedor(m[1]);
  const mult = UNIDADE[m[2].toLowerCase()];
  if (n === null || !mult) return null;
  const s = Math.round((n * mult) / BYTES_POR_SEGUNDO);
  return s > 0 ? s : 1;
};

const digitalVox: ProvedorDeVoz = {
  nome: "digitalvox",
  rotulo: "Digital Vox",

  /**
   * Consulta o relatório de hoje com limite 1: prova TOKEN e KEY sem ligar
   * para ninguém. A Digital Vox não tem cadastro de callback.
   */
  async testar(cred) {
    try {
      const agora = new Date();
      await listar(cred, "cdr", {
        de: new Date(agora.getTime() - 60 * 60 * 1000),
        ate: agora,
        limit: 1
      });
    } catch (err: any) {
      return { ok: false, erro: err?.message || String(err) };
    }
    if (!String(cred.deviceId || "").trim()) {
      return {
        ok: true,
        aviso:
          "TOKEN e KEY válidos, mas falta o ID da linha (device_id): sem ele não dá para ligar."
      };
    }
    return { ok: true };
  },

  async ligar(cred, { origem, destino }) {
    const deviceId = String(cred.deviceId || "").trim();
    if (!deviceId) {
      throw new Error("falta o ID da linha (device_id) na configuração de telefonia");
    }

    let data: any;
    try {
      ({ data } = await axios.post(
        endereco(cred, "click2call"),
        {
          device_id: /^\d+$/.test(deviceId) ? Number(deviceId) : deviceId,
          src: paraDiscagemNacional(origem),
          dst: paraDiscagemNacional(destino)
        },
        { headers: { "Content-Type": "application/json" }, timeout: TIMEOUT }
      ));
    } catch (err: any) {
      throw new Error(detalheDoErroHttp(err));
    }

    const m = motivo(data);
    if (m) throw new Error(m);

    // O click2call não devolve id: a ligação é achada no relatório depois.
    return { externalId: null };
  },

  async resultado(cred, ligacao): Promise<ResultadoNoProvedor | null> {
    const registros = await listar(cred, "cdr", {
      de: new Date(ligacao.createdAt.getTime() - ANTES_MS),
      ate: new Date(Date.now() + 60 * 1000)
    });
    const r = acharRegistro(registros, ligacao);
    if (!r) return null;

    // A conta da Destaque-se devolve só `duration` (segundos, string) — o
    // `real_duration` da documentação não vem (CDR real, 2026-09-29).
    const real = numeroDoProvedor(r.real_duration ?? r.duration);
    return {
      // Duração acima de zero é conversa: o cliente atendeu.
      atendida: Boolean(real && real > 0),
      durationSec: real === null ? null : Math.round(real),
      cost: numeroDoProvedor(r.total_price)
    };
  },

  async acharGravacao(cred, ligacao) {
    const registros = await listar(cred, "recording", {
      de: new Date(ligacao.createdAt.getTime() - ANTES_MS),
      ate: new Date(Date.now() + 60 * 1000)
    });
    const r = acharRegistro(registros, ligacao);
    if (r?.record_id === undefined || r?.record_id === null) return null;
    return { ref: String(r.record_id), durationSec: segundosDaGravacao(r.size) };
  },

  async baixarGravacao(cred, ref) {
    let resposta: any;
    try {
      resposta = await axios.get(endereco(cred, "recording"), {
        params: { id_record: ref, is_download: 1 },
        responseType: "stream",
        timeout: 60000
      });
    } catch (err: any) {
      throw new Error(detalheDoErroHttp(err));
    }

    const tipo = String(resposta.headers?.["content-type"] || "");
    // Um JSON no lugar do áudio é o NextBilling dizendo que não achou.
    if (/json|html/i.test(tipo)) {
      resposta.data.destroy();
      throw new Error("a Digital Vox não devolveu o áudio desta gravação");
    }
    return { stream: resposta.data, contentType: tipo || "audio/mpeg" };
  }
};

export default digitalVox;
