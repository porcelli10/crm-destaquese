import https from "https";
import zlib from "zlib";
import axios, { AxiosError } from "axios";

/*
 * Cliente da API do Sistema Nacional da NFS-e (Sefin Nacional).
 *
 * A conexão é autenticada pelo PRÓPRIO certificado A1 da empresa (TLS mútuo):
 * é ele que diz ao portal quem está emitindo. A verificação do certificado do
 * servidor fica LIGADA — desligá-la para "fazer funcionar" mandaria o
 * certificado da loja para quem estivesse no meio do caminho.
 *
 * O corpo do envio é a DPS assinada, compactada em GZip e em Base64, no campo
 * `dpsXmlGZipB64`. As URLs podem ser trocadas por variável de ambiente sem
 * mexer em código, porque é o tipo de coisa que o governo muda.
 */

export const URLS_SEFIN = {
  homologacao:
    process.env.NFSE_SEFIN_URL_HOMOLOGACAO ||
    "https://sefin.producaorestrita.nfse.gov.br/SefinNacional",
  producao:
    process.env.NFSE_SEFIN_URL_PRODUCAO || "https://sefin.nfse.gov.br/SefinNacional"
};

/**
 * Ambiente de Dados Nacional (ADN). É dele que sai o DANFSe oficial — o PDF
 * da NFS-e que o portal gera. O caminho já esteve na Sefin e mudou para cá.
 */
export const URLS_ADN = {
  homologacao:
    process.env.NFSE_ADN_URL_HOMOLOGACAO || "https://adn.producaorestrita.nfse.gov.br",
  producao: process.env.NFSE_ADN_URL_PRODUCAO || "https://adn.nfse.gov.br"
};

const TEMPO_LIMITE_MS = 60 * 1000;

export interface Credencial {
  chavePem: string;
  certificadoPem: string;
  /** O certificado em DER/Base64, que vai no KeyInfo da assinatura. */
  certificadoBase64: string;
}

export type ResultadoDoEnvio =
  | {
      tipo: "autorizada";
      chaveAcesso: string;
      numeroNfse: string | null;
      nfseXml: string | null;
      alertas: string[];
    }
  | { tipo: "rejeitada"; motivo: string; codigos: string[] }
  | { tipo: "incerto"; motivo: string };

const cliente = (ambiente: "homologacao" | "producao", cred: Credencial) =>
  axios.create({
    baseURL: URLS_SEFIN[ambiente],
    timeout: TEMPO_LIMITE_MS,
    httpsAgent: new https.Agent({
      key: cred.chavePem,
      cert: cred.certificadoPem,
      keepAlive: false
    }),
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    // Quem decide o que é erro é `classificar`, não o axios.
    validateStatus: () => true
  });

const DECLARACAO_XML = '<?xml version="1.0" encoding="UTF-8"?>';

/**
 * O portal recusa (E1229) o documento sem a declaração XML no início. Ela
 * fica FORA do `infDPS`, então acrescentá-la não mexe na assinatura.
 */
export const comDeclaracaoXml = (xml: string): string =>
  xml.trimStart().startsWith("<?xml") ? xml : `${DECLARACAO_XML}${xml}`;

export const gzipBase64 = (xml: string): string =>
  zlib.gzipSync(Buffer.from(comDeclaracaoXml(xml), "utf8")).toString("base64");

export const deGzipBase64 = (b64: string): string =>
  zlib.gunzipSync(Buffer.from(b64, "base64")).toString("utf8");

/** Lê um campo ignorando maiúsculas: o portal já devolveu os dois jeitos. */
const campo = (obj: any, nome: string): any => {
  if (!obj || typeof obj !== "object") return undefined;
  const chave = Object.keys(obj).find(k => k.toLowerCase() === nome.toLowerCase());
  return chave ? obj[chave] : undefined;
};

/** As mensagens do portal já vêm em português; aqui só se juntam. */
export const lerErros = (corpo: any): { motivo: string; codigos: string[] } => {
  const lista = campo(corpo, "erros") || campo(corpo, "erro") || [];
  const itens = Array.isArray(lista) ? lista : [lista];
  const codigos: string[] = [];
  const frases = itens
    .map((e: any) => {
      if (typeof e === "string") return e;
      const codigo = campo(e, "codigo");
      if (codigo) codigos.push(String(codigo));
      const descricao = campo(e, "descricao") || campo(e, "mensagem") || "";
      const complemento = campo(e, "complemento");
      return [codigo ? `[${codigo}]` : "", descricao, complemento ? `(${complemento})` : ""]
        .filter(Boolean)
        .join(" ");
    })
    .filter(Boolean);
  const mensagem = campo(corpo, "mensagem") || campo(corpo, "message");
  if (!frases.length && mensagem) frases.push(String(mensagem));
  return { motivo: frases.join(" · "), codigos };
};

const numeroDaNfse = (xml: string | null): string | null => {
  const achado = xml?.match(/<nNFSe>(\d+)<\/nNFSe>/);
  return achado ? achado[1] : null;
};

/**
 * Classifica a resposta do envio. A distinção que importa é "rejeitada" ×
 * "incerto": rejeitada é definitiva (o portal disse não, e a DPS não existe
 * lá); incerto é "não sei se chegou" — rede, tempo esgotado, 5xx, DPS já
 * existente — e aí NUNCA se emite outra: consulta-se a mesma.
 */
export const classificarEnvio = (status: number, corpo: any): ResultadoDoEnvio => {
  if (status >= 200 && status < 300) {
    const chaveAcesso = campo(corpo, "chaveAcesso");
    if (!chaveAcesso) {
      return { tipo: "incerto", motivo: "O portal respondeu sem a chave de acesso." };
    }
    const b64 = campo(corpo, "nfseXmlGZipB64");
    let nfseXml: string | null = null;
    try {
      nfseXml = b64 ? deGzipBase64(b64) : null;
    } catch {
      nfseXml = null;
    }
    const alertas = (campo(corpo, "alertas") || []).map((a: any) =>
      typeof a === "string" ? a : campo(a, "descricao") || JSON.stringify(a)
    );
    return {
      tipo: "autorizada",
      chaveAcesso: String(chaveAcesso),
      numeroNfse: numeroDaNfse(nfseXml),
      nfseXml,
      alertas
    };
  }

  const { motivo, codigos } = lerErros(corpo);

  if (status === 409 || /j[aá] (existe|foi)|duplicad/i.test(motivo)) {
    return { tipo: "incerto", motivo: motivo || "A DPS já existe no portal." };
  }
  if (status >= 500 || status === 0) {
    return {
      tipo: "incerto",
      motivo: `O portal não respondeu direito (HTTP ${status}). ${motivo}`.trim()
    };
  }
  if (status === 401 || status === 403) {
    return {
      tipo: "rejeitada",
      motivo:
        motivo ||
        "O portal recusou o certificado. Confira se o certificado é do CNPJ da empresa e se a empresa está habilitada no emissor nacional.",
      codigos
    };
  }
  return {
    tipo: "rejeitada",
    motivo: motivo || `O portal recusou a DPS (HTTP ${status}).`,
    codigos
  };
};

const motivoDeRede = (err: any): string => {
  const e = err as AxiosError;
  if (e.code === "ECONNABORTED" || /timeout/i.test(String(e.message))) {
    return "O portal não respondeu a tempo.";
  }
  return `Não deu para falar com o portal: ${e.message}`;
};

export const enviarDps = async (
  ambiente: "homologacao" | "producao",
  cred: Credencial,
  xmlAssinado: string
): Promise<ResultadoDoEnvio> => {
  try {
    const resposta = await cliente(ambiente, cred).post("/nfse", {
      dpsXmlGZipB64: gzipBase64(xmlAssinado)
    });
    return classificarEnvio(resposta.status, resposta.data);
  } catch (err) {
    return { tipo: "incerto", motivo: motivoDeRede(err) };
  }
};

export type ResultadoDaConsulta =
  | { tipo: "encontrada"; chaveAcesso: string }
  | { tipo: "nao_encontrada" }
  | { tipo: "incerto"; motivo: string };

/** A DPS chegou ao portal? Pelo Id dela. */
export const consultarDps = async (
  ambiente: "homologacao" | "producao",
  cred: Credencial,
  idDps: string
): Promise<ResultadoDaConsulta> => {
  try {
    const resposta = await cliente(ambiente, cred).get(`/dps/${idDps}`);
    if (resposta.status === 404) return { tipo: "nao_encontrada" };
    const chave = campo(resposta.data, "chaveAcesso");
    if (resposta.status >= 200 && resposta.status < 300 && chave) {
      return { tipo: "encontrada", chaveAcesso: String(chave) };
    }
    return {
      tipo: "incerto",
      motivo: lerErros(resposta.data).motivo || `HTTP ${resposta.status}`
    };
  } catch (err) {
    return { tipo: "incerto", motivo: motivoDeRede(err) };
  }
};

/** O XML da NFS-e autorizada, pela chave de acesso. */
export const buscarNfse = async (
  ambiente: "homologacao" | "producao",
  cred: Credencial,
  chaveAcesso: string
): Promise<{ nfseXml: string | null; numeroNfse: string | null }> => {
  try {
    const resposta = await cliente(ambiente, cred).get(`/nfse/${chaveAcesso}`);
    const b64 = campo(resposta.data, "nfseXmlGZipB64");
    const nfseXml = b64 ? deGzipBase64(b64) : null;
    return { nfseXml, numeroNfse: numeroDaNfse(nfseXml) };
  } catch {
    return { nfseXml: null, numeroNfse: null };
  }
};

export type ResultadoDoEvento =
  | { tipo: "registrado"; eventoXml: string | null }
  | { tipo: "rejeitado"; motivo: string }
  | { tipo: "incerto"; motivo: string };

/**
 * Classifica a resposta do registro de evento. "Evento já registrado" é
 * SUCESSO: é o reenvio de um cancelamento que chegou da primeira vez e cuja
 * resposta se perdeu. Mesma régua do 410 do Google ao apagar compromisso.
 */
export const classificarEvento = (status: number, corpo: any): ResultadoDoEvento => {
  if (status >= 200 && status < 300) {
    const b64 = campo(corpo, "eventoXmlGZipB64");
    let eventoXml: string | null = null;
    try {
      eventoXml = b64 ? deGzipBase64(b64) : null;
    } catch {
      eventoXml = null;
    }
    return { tipo: "registrado", eventoXml };
  }
  const { motivo } = lerErros(corpo);
  if (status === 409 || /j[aá] (registrad|existe|foi)|duplicad|j[aá] cancelad/i.test(motivo)) {
    return { tipo: "registrado", eventoXml: null };
  }
  if (status >= 500 || status === 0) {
    return { tipo: "incerto", motivo: `O portal não respondeu direito (HTTP ${status}). ${motivo}`.trim() };
  }
  return { tipo: "rejeitado", motivo: motivo || `O portal recusou o cancelamento (HTTP ${status}).` };
};

export const enviarEvento = async (
  ambiente: "homologacao" | "producao",
  cred: Credencial,
  chaveAcesso: string,
  xmlAssinado: string
): Promise<ResultadoDoEvento> => {
  try {
    const resposta = await cliente(ambiente, cred).post(`/nfse/${chaveAcesso}/eventos`, {
      pedidoRegistroEventoXmlGZipB64: gzipBase64(xmlAssinado)
    });
    return classificarEvento(resposta.status, resposta.data);
  } catch (err) {
    return { tipo: "incerto", motivo: motivoDeRede(err) };
  }
};

export type ResultadoDoDanfse =
  | { tipo: "ok"; pdf: Buffer }
  | { tipo: "indisponivel"; motivo: string };

/**
 * O DANFSe OFICIAL, gerado pelo portal: `GET {adn}/danfse/{chave}`, com o
 * mesmo certificado da emissão (TLS mútuo).
 *
 * Só conta como PDF o que COMEÇA com `%PDF`: o ADN já respondeu 200 com
 * página de erro, e um HTML salvo como .pdf iria para o cliente como se fosse
 * a nota. O endpoint é conhecido por oscilar (502/503) — quem chama decide o
 * que fazer quando ele não entrega.
 */
export const baixarDanfse = async (
  ambiente: "homologacao" | "producao",
  cred: Credencial,
  chaveAcesso: string
): Promise<ResultadoDoDanfse> => {
  try {
    const resposta = await axios.get(`${URLS_ADN[ambiente]}/danfse/${chaveAcesso}`, {
      timeout: 30 * 1000,
      responseType: "arraybuffer",
      httpsAgent: new https.Agent({
        key: cred.chavePem,
        cert: cred.certificadoPem,
        keepAlive: false
      }),
      headers: { Accept: "application/pdf" },
      validateStatus: () => true
    });
    const corpo = Buffer.from(resposta.data || []);
    if (resposta.status === 200 && corpo.subarray(0, 4).toString("latin1") === "%PDF") {
      return { tipo: "ok", pdf: corpo };
    }
    let detalhe = "";
    try {
      detalhe = lerErros(JSON.parse(corpo.toString("utf8"))).motivo;
    } catch {
      detalhe = "";
    }
    return {
      tipo: "indisponivel",
      motivo: `O portal não entregou o DANFSe (HTTP ${resposta.status}).${detalhe ? ` ${detalhe}` : ""}`
    };
  } catch (err) {
    return { tipo: "indisponivel", motivo: motivoDeRede(err) };
  }
};
