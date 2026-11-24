/**
 * Canal "📞 Ligação (IA)" dos Funis de mensagem (2026-11-24).
 *
 * O passo não manda mensagem: pede ao AGENTE DE IA (evento `agent.call`) que telefone para o contato e
 * converse em tempo real. O agente liga UMA vez por passo e devolve o resultado em
 * `POST /api/funnel-runs/resultado-ligacao`: atendeu → a execução para com o desfecho; não atendeu → nada
 * para e o próximo passo sai na hora dele (2ª ligação, template…). Caso de uso do piloto: reagendar quem
 * caiu em "Não compareceu".
 *
 * Fica FORA de `CANAIS_DA_CAMPANHA` de propósito: aquela lista também é a das campanhas, e campanha não liga.
 * A guarda da janela de 24 h não vale aqui (`passoAtravessaJanelaFechada` só confere WhatsApp).
 */
import { CANAIS_DA_CAMPANHA } from "./canaisDaCampanha";

export const CANAL_LIGACAO = "ligacao";

/** Canais que um passo de FUNIL aceita. */
export const CANAIS_DO_FUNIL: readonly string[] = [...CANAIS_DA_CAMPANHA, CANAL_LIGACAO];

/** Configuração da empresa (tabela Settings) que libera o canal. Liga junto com a ligação no painel do agente. */
export const CHAVE_LIGACAO_IA = "ligacaoIa";

/** Rótulos dos desfechos que o agente devolve (lib/ligacao.ts do agente). */
const ROTULO_DO_DESFECHO: Record<string, string> = {
  remarcou: "remarcou",
  interessado: "quer seguir",
  quer_depois: "quer, mas depois",
  sem_interesse: "sem interesse",
  nao_ligar_mais: "pediu para não ligar",
  pessoa_errada: "pessoa errada",
  indefinido: "conversa sem desfecho"
};

/** Motivo que vai em `stoppedReason` quando a ligação foi atendida. */
export const motivoDeParadaDaLigacao = (desfecho: unknown): string => {
  const chave = String(desfecho ?? "").trim();
  return `ligação: ${ROTULO_DO_DESFECHO[chave] || "atendida"}`;
};
