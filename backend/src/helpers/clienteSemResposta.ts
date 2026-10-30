/**
 * Regras puras do gatilho "Cliente sem resposta da equipe" (2026-10-30).
 *
 * O caso que o motivou é o orçamento: o atendente aceitou, mandou o preço, e o
 * cliente respondeu. Se ninguém da equipe responde em X minutos, a coluna avisa
 * quem está com o atendimento e/ou devolve ao agente de IA. Antes disso, o
 * agente assumia sozinho, 30 min depois, por cima de quem tinha aceitado
 * (IBTECH, ticket 216721).
 *
 * Medido na IBTECH (14 dias, follow-up de orçamento interrompido porque o
 * cliente respondeu): 107 respostas do agente (mediana < 1 min, 40 fora do
 * horário) e 96 da equipe pelo painel (mediana 3 min, só 6 acima de 30 min).
 */

/**
 * Fala do cliente que NÃO pede resposta: confirmação, agradecimento, "vou
 * ver". Devolver ao agente por causa de um "ok" tiraria o atendimento de quem
 * orçou sem ter o que responder — e o agente também não responde a isso
 * (`decidirRespostaNaDevolucao` no repositório dele).
 */
const SO_CONFIRMACAO = new RegExp(
  "^(?:" +
    [
      "ok+",
      "okay",
      "blz",
      "beleza",
      "obrigad[oa]s?",
      "muito obrigad[oa]",
      "obg",
      "brigad[oa]",
      "valeu",
      "vlw",
      "certo",
      "ta bom",
      "ta",
      "entendi",
      "combinado",
      "perfeito",
      "show",
      "top",
      "otimo",
      "certinho",
      "tudo bem",
      "de nada",
      "sim obrigad[oa]",
      "ok obrigad[oa]",
      "vou ver",
      "vou pensar",
      "vou analisar",
      "(?:te|lhe) (?:falo|aviso|retorno|chamo) depois",
      "depois (?:te )?(?:falo|aviso|retorno)",
      "qualquer coisa (?:te )?(?:falo|aviso|chamo)"
    ].join("|") +
    ")$"
);

const semAcento = (s: string): string =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Puro: a fala é só confirmação/agradecimento/emoji? Vazio NÃO é (mídia). */
export const ehSoConfirmacao = (corpo: string | null | undefined): boolean => {
  const bruto = String(corpo ?? "").trim();
  if (!bruto) return false;
  // Só emoji e pontuação ("👍", "🙏🙏", "!!") não pede resposta.
  const semEmoji = bruto.replace(/[\p{Extended_Pictographic}‍️\s.!,;]+/gu, "");
  if (!semEmoji) return true;
  const t = semAcento(bruto.toLowerCase())
    .replace(/[\p{Extended_Pictographic}‍️]/gu, " ")
    .replace(/[.!,;?]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return SO_CONFIRMACAO.test(t);
};

export interface FalaDoCliente {
  body?: string | null;
  mediaType?: string | null;
}

/**
 * Puro: as falas do cliente desde a última resposta da loja pedem resposta?
 * Basta UMA que peça. Mídia (áudio, foto, documento) sempre pede — um áudio
 * pode ser a pergunta inteira. Lista vazia não pede.
 */
export const falasPedemResposta = (falas: FalaDoCliente[]): boolean =>
  falas.some(f => {
    const corpo = String(f.body ?? "").trim();
    const midia = String(f.mediaType ?? "");
    const ehMidia = !!midia && !["conversation", "extendedTextMessage", "chat", "text"].includes(midia);
    if (ehMidia) return true;
    return !!corpo && !ehSoConfirmacao(corpo);
  });

/** Teto de minutos do gatilho: uma semana. Piso 1 (o job roda de minuto em minuto). */
export const MINUTOS_MIN = 1;
export const MINUTOS_MAX = 7 * 24 * 60;

/** Puro: os minutos do gatilho, ou null se inválido. */
export const minutosDoGatilho = (gatilho: any): number | null => {
  const n = Number(gatilho?.minutes);
  if (!Number.isFinite(n) || n < MINUTOS_MIN || n > MINUTOS_MAX) return null;
  return Math.round(n);
};
