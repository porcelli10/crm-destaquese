import { diaCivil } from "./periodoDoRelatorio";

/**
 * As regras do Modo TV das O.S. — puras, sem banco.
 *
 * ## O prazo é um DIA, não um instante
 *
 * A previsão de entrega vem de um `<input type="date">` e é gravada como
 * meia-noite UTC do dia escolhido. Comparar esse instante com "agora" daria
 * "vencido" às 21h do dia ANTERIOR no Brasil (o container roda em UTC). Por
 * isso a comparação é entre dias civis: o dia gravado (a parte de data do
 * ISO) contra o dia de hoje no fuso do Brasil (`diaCivil`).
 *
 * ## Um destaque principal, e as marcas ao lado
 *
 * Uma O.S. pode ser urgente E estar vencida E aguardar peça. A cor do cartão é
 * a de MAIOR prioridade; as outras aparecem como etiquetas. A ordem é a de
 * quem precisa agir primeiro: o que já venceu, o que a equipe marcou como
 * urgente, o que vence hoje ou amanhã, e o que está parado esperando peça.
 */

export type Destaque =
  | "vencido"
  | "urgente"
  | "prazo_proximo"
  | "aguardando_peca"
  | "normal";

export const ORDEM_DOS_DESTAQUES: Destaque[] = [
  "vencido",
  "urgente",
  "prazo_proximo",
  "aguardando_peca",
  "normal"
];

const UM_DIA = 24 * 60 * 60 * 1000;

/** O dia (YYYY-MM-DD) da previsão, ou nulo quando não há previsão legível. */
export const diaDaPrevisao = (previsao: any): string | null => {
  if (previsao === null || previsao === undefined || previsao === "") return null;
  if (typeof previsao === "string" && /^\d{4}-\d{2}-\d{2}/.test(previsao)) {
    return previsao.slice(0, 10);
  }
  const data = previsao instanceof Date ? previsao : new Date(previsao);
  if (Number.isNaN(data.getTime())) return null;
  return data.toISOString().slice(0, 10);
};

/** Dias até a previsão, contados em dias civis: 0 = hoje, -1 = venceu ontem. */
export const diasAtePrevisao = (previsao: any, agora: number): number | null => {
  const dia = diaDaPrevisao(previsao);
  if (!dia) return null;
  const hoje = diaCivil(agora);
  return Math.round(
    (Date.parse(`${dia}T00:00:00Z`) - Date.parse(`${hoje}T00:00:00Z`)) / UM_DIA
  );
};

export interface OsParaDestaque {
  urgent?: boolean | null;
  needsPart?: boolean | null;
  deliveryForecast?: any;
}

/** Todas as marcas que valem para a O.S., na ordem de prioridade. */
export const marcasDaOs = (os: OsParaDestaque, agora: number): Destaque[] => {
  const marcas: Destaque[] = [];
  const dias = diasAtePrevisao(os.deliveryForecast, agora);

  if (dias !== null && dias < 0) marcas.push("vencido");
  if (os.urgent) marcas.push("urgente");
  // Hoje ou amanhã. Vencido já é a marca mais forte e não repete aqui.
  if (dias !== null && dias >= 0 && dias <= 1) marcas.push("prazo_proximo");
  if (os.needsPart) marcas.push("aguardando_peca");

  return marcas;
};

export const destaqueDaOs = (os: OsParaDestaque, agora: number): Destaque =>
  marcasDaOs(os, agora)[0] || "normal";

export interface OsOrdenavel extends OsParaDestaque {
  number?: number | null;
}

/**
 * Ordena a TV: destaque mais forte primeiro; dentro do mesmo destaque, o prazo
 * mais próximo (sem prazo vai para o fim); empate pelo número da O.S., o mais
 * antigo primeiro — é o que está há mais tempo na bancada.
 */
export const ordenarParaTv = <T extends OsOrdenavel>(ordens: T[], agora: number): T[] => {
  const peso = (os: T) => ORDEM_DOS_DESTAQUES.indexOf(destaqueDaOs(os, agora));
  const prazo = (os: T) => {
    const dias = diasAtePrevisao(os.deliveryForecast, agora);
    return dias === null ? Number.POSITIVE_INFINITY : dias;
  };

  return [...ordens].sort(
    (a, b) =>
      peso(a) - peso(b) ||
      prazo(a) - prazo(b) ||
      (Number(a.number) || 0) - (Number(b.number) || 0)
  );
};

/** Quantas O.S. caem em cada marca (uma O.S. conta em todas as que tiver). */
export const resumoParaTv = (
  ordens: OsParaDestaque[],
  agora: number
): Record<Exclude<Destaque, "normal">, number> & { total: number } => {
  const resumo = {
    total: ordens.length,
    vencido: 0,
    urgente: 0,
    prazo_proximo: 0,
    aguardando_peca: 0
  };
  ordens.forEach(os => {
    marcasDaOs(os, agora).forEach(m => {
      if (m !== "normal") resumo[m] += 1;
    });
  });
  return resumo;
};
