/**
 * Assinatura das mensagens do agente de IA (`*Nome:*\n` + texto), no mesmo
 * formato da assinatura do atendente no painel. Vazio quando desligada, sem
 * nome ou sem texto — nunca assina o vazio.
 */
export const CHAVE_ASSINAR_AGENTE = "assinarMensagensDoAgente";
export const CHAVE_NOME_DO_AGENTE = "nomeDoAgente";

export const assinarTextoDoAgente = (
  texto: string | undefined | null,
  ligado: boolean,
  nome: string | undefined | null
): string | undefined | null => {
  const limpo = String(nome || "").replace(/[*\n\r]/g, " ").trim();
  if (!ligado || !limpo || !texto || !String(texto).trim()) return texto;
  return `*${limpo}:*\n${texto}`;
};
