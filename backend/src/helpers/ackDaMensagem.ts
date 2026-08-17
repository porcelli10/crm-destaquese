/**
 * Decide se um `ack` que chegou pelo webhook deve substituir o que está no
 * banco.
 *
 * A escala é a do Baileys — `0 não entregue · 1 pendente · 2 enviada ·
 * 3 entregue · 4/5 lida` (ver `WABAServices/ackOficial.ts`). Repare que a
 * FALHA é o **zero**, e não o topo: comparar com `>` puro, como os quatro
 * webhooks faziam até 2026-08-17, descarta toda falha em silêncio.
 *
 * Foi assim que a janela de 24h fechada virou "a mensagem fica com o
 * reloginho para sempre": a mensagem nasce com `ack: 1`, a Meta aceita o POST
 * (devolve wamid), e a recusa chega DEPOIS, no webhook de status, com
 * `failed → 0`. Como 0 nunca é maior que 1, o `update` não acontecia, o socket
 * não avisava ninguém e nada aparecia na tela. Medido na produção em
 * 2026-08-17, empresa 9: a mensagem de teste tinha `createdAt` igual ao
 * `updatedAt` — nenhum status jamais foi aplicado nela.
 *
 * Duas regras, e as duas importam:
 *
 * 1. **Falha vence qualquer progresso.** É o único status que o atendente
 *    precisa ver, e ele chega depois do `sent`.
 * 2. **Falha é terminal: nada a desfaz.** Sem isso, um `delivered` atrasado
 *    (ou um reenvio de webhook, que a Meta faz) apagaria o vermelho e a
 *    mensagem voltaria a parecer entregue.
 */
export const deveAplicarAck = (atual: number, novo: number): boolean => {
  if (novo === 0) return atual !== 0;
  if (atual === 0) return false;
  return novo > atual;
};

export default deveAplicarAck;
