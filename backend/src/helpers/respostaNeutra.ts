/**
 * A fala do cliente é só um "recebi" — "Ok", "Obrigada!", "Entendi", "Blz", "👍", "vou ver e te aviso"?
 *
 * Existe para a Guarda 2 do funil (`DispararPassoDoFunilService`). O cliente falando por último PARA a sequência
 * (ele está esperando a loja). Mas quem respondeu só "Ok! Obrigada." ao orçamento não está esperando nada — e o
 * funil "Ficou bom pra você o orçamento?" morria ali, antes do 1º passo, sem ninguém cobrar depois.
 * Caso que abriu o chamado (LordFix, 18/11): orçamento do MacBook às 22:50, "Ok! Obrigada." às 23:36, execução
 * 6633 parada com "o cliente respondeu" e nenhuma mensagem até a equipe mexer no card dias depois.
 * Medido nos 14 dias até 18/11: das 816 execuções paradas por "o cliente respondeu", 86 (23 empresas) foram só
 * esse tipo de fala, e em 63 a loja não falou mais nada depois.
 *
 * Regra conservadora (o erro barato é o de hoje: parar): neutra só se TODAS as palavras são de agradecimento,
 * confirmação de leitura ou "vou ver/pensar e te falo". Pergunta, número, link, mídia, "sim" sozinho (pode ser
 * resposta) e qualquer palavra fora da lista → não é neutra. Aceite e recusa já saem antes por `clienteDecidiu`.
 */

const semAcento = (s: string): string =>
  (s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const FRASES =
  /\b(?:vou (?:ver|pensar|analisar|verificar|avaliar|olhar|conversar|falar|consultar)(?: com [a-z]+(?: [a-z]+)?)?(?: (?:aqui|direitinho|com calma))?(?: e (?:ja )?(?:te )?(?:falo|aviso|retorno|digo))?|qualquer coisa(?: te| eu)? (?:chamo|aviso|falo|retorno)|depois (?:te )?(?:falo|aviso|retorno|vejo)|(?:te|eu|ja te) (?:falo|aviso|retorno|digo)|vou te avisando|pelo retorno|pela (?:atencao|informacao|resposta)|muito obrigad[oa]|tudo bem|ta bom|ta bem|ta certo|ta otimo|ta joia|ah sim|a sim|com calma|por enquanto)\b/g;

const PALAVRAS = new Set(
  (
    "ok okay oks okk okkk okey ta blz beleza certo certinho entendi entendido ah ahh ha aham hum hmm humm " +
    "obrigado obrigada obrigadao obg obgd brigado brigada valeu vlw agradeco grato grata show perfeito otimo joia " +
    "e eu amigo amiga moca moco querida querido senhor senhora bom boa dia tarde noite muito mto bem entao " +
    "tranquilo tranquila"
  ).split(" ")
);

export const respostaNeutra = (texto: string | null | undefined): boolean => {
  const bruto = semAcento(texto || "");
  if (!bruto.trim() || bruto.includes("?")) return false;
  if (/^\[|\.(?:jpe?g|png|webp|pdf|mp4|ogg|opus|mp3)\b|https?:/.test(bruto)) return false;
  const palavras = bruto
    .replace(FRASES, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (palavras.some(p => /\d/.test(p))) return false;
  // Só emoji/pontuação ("👍", "🙏🏼") também é recibo; o vazio de verdade já saiu acima.
  return palavras.every(p => PALAVRAS.has(p));
};
