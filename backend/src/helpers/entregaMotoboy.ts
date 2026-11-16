/*
 * Regras puras da entrega/busca com motoboy. Sem banco.
 */

export const STATUS_ATIVOS = ["a_caminho", "chegando"];
export const STATUS_FINAIS = ["concluida", "cancelada"];
export const STATUS = ["aguardando", ...STATUS_ATIVOS, ...STATUS_FINAIS];

export const TIPOS = ["entrega", "busca"];

/** A partir daqui o cliente recebe "chegando". */
export const RAIO_CHEGANDO_M = 300;

/** Sem posição nova há mais que isto, a tela diz "sem sinal". */
export const SEM_SINAL_MS = 2 * 60 * 1000;

const numero = (v: any): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

export interface PosicaoRecebida {
  token: string;
  lat: number;
  lng: number;
  recordedAt: Date;
  speedKmh: number | null;
  bearing: number | null;
  accuracy: number | null;
  battery: number | null;
}

/**
 * `timestamp` do app: segundos (o Traccar Client atual), milissegundos ou
 * ISO. Sem data ou com data absurda vale "agora" — a posição continua útil.
 */
export const lerInstante = (v: any, agora = Date.now()): Date => {
  if (v === null || v === undefined || v === "") return new Date(agora);
  const n = Number(v);
  let ms: number;
  if (Number.isFinite(n)) ms = n < 1e11 ? n * 1000 : n;
  else ms = new Date(String(v).replace(" ", "T")).getTime();
  // Relógio do celular errado (futuro ou mais de 2 dias atrás): usa agora.
  if (!Number.isFinite(ms) || ms > agora + 5 * 60000 || ms < agora - 2 * 86400000) {
    return new Date(agora);
  }
  return new Date(ms);
};

/** Bateria em 0..100 (o app pode mandar 0.75 ou 75). */
const lerBateria = (v: any): number | null => {
  const n = numero(v);
  if (n === null || n < 0) return null;
  const pct = n <= 1 ? n * 100 : n;
  return pct > 100 ? null : Math.round(pct);
};

/**
 * Lê a posição no formato do Traccar Client (protocolo OsmAnd: `id`, `lat`,
 * `lon`, `timestamp`, `speed` em nós, `bearing`, `accuracy`, `batt`), vindo
 * no corpo (POST de formulário, o app atual) ou na query (versões antigas).
 * Aceita também o JSON de apps de geolocalização em segundo plano, por
 * segurança. O token pode vir no caminho da URL.
 */
export const lerPosicao = (
  dados: Record<string, any>,
  tokenDoCaminho?: string | null,
  agora = Date.now()
): PosicaoRecebida | null => {
  const d = dados || {};
  const loc = d.location && typeof d.location === "object" ? d.location : null;
  const coords = loc?.coords || {};

  const token = String(tokenDoCaminho || d.id || d.deviceid || d.device_id || "").trim();

  let lat = numero(d.lat ?? coords.latitude);
  let lng = numero(d.lon ?? d.lng ?? coords.longitude);
  if ((lat === null || lng === null) && typeof d.location === "string") {
    const [a, b] = d.location.split(",");
    lat = numero(a);
    lng = numero(b);
  }

  if (!token || lat === null || lng === null) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;

  const nos = numero(d.speed);
  const mps = numero(coords.speed);
  const speedKmh =
    nos !== null && nos >= 0
      ? Math.round(nos * 1.852 * 10) / 10
      : mps !== null && mps >= 0
      ? Math.round(mps * 3.6 * 10) / 10
      : null;

  return {
    token,
    lat,
    lng,
    recordedAt: lerInstante(d.timestamp ?? loc?.timestamp, agora),
    speedKmh,
    bearing: numero(d.bearing ?? d.heading ?? coords.heading),
    accuracy: numero(d.accuracy ?? coords.accuracy),
    battery: lerBateria(d.batt ?? d.battery?.level ?? d.battery)
  };
};

/** Distância em metros (haversine). */
export const distanciaMetros = (
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number => {
  const r = 6371000;
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * r * Math.asin(Math.sqrt(a)));
};

export const primeiroNome = (nome?: string | null): string =>
  String(nome || "").trim().split(/\s+/)[0] || "";

export const numeroDaEntrega = (n: any): string => String(Number(n) || 0).padStart(4, "0");

interface Contexto {
  tipo: string;
  loja: string;
  motoboy?: string | null;
  cliente?: string | null;
  link?: string | null;
}

const saudacao = (cliente?: string | null) => {
  const nome = primeiroNome(cliente);
  return nome ? `Olá, ${nome}!` : "Olá!";
};

/** Mensagem de saída do motoboy, com o link de acompanhamento. */
export const mensagemDeSaida = ({ tipo, loja, motoboy, cliente, link }: Contexto): string => {
  const quem = primeiroNome(motoboy) ? `O ${primeiroNome(motoboy)}, motoboy da ${loja},` : `O motoboy da ${loja}`;
  const acao =
    tipo === "busca" ? "está a caminho para buscar o seu aparelho" : "saiu para fazer a sua entrega";
  const acompanhe = link ? `\n\nAcompanhe em tempo real: ${link}` : "";
  return `${saudacao(cliente)} ${quem} ${acao}.${acompanhe}`;
};

export const mensagemChegando = ({ tipo, motoboy }: Contexto): string => {
  const quem = primeiroNome(motoboy) || "O motoboy";
  return tipo === "busca"
    ? `${quem} está chegando para buscar o seu aparelho. Pode deixá-lo à mão, por favor.`
    : `${quem} está chegando com a sua entrega!`;
};

export const mensagemConcluida = ({ tipo, loja }: Contexto): string =>
  tipo === "busca"
    ? `Seu aparelho foi retirado e está a caminho da ${loja}. Avisaremos sobre os próximos passos.`
    : `Entrega concluída. Obrigado pela preferência — ${loja}.`;
