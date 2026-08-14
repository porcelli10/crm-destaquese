/**
 * Traduz o status que a Meta manda para a escala de `ack` que a CONVERSA usa:
 *
 *   0 não entregue · 1 pendente · 2 enviada · 3 entregue · 4/5 lida
 *
 * Essa escala é a do Baileys, veio primeiro, e é a que o
 * `MessagesList.renderMessageAck` lê. Todo canal traduz para ela.
 *
 * **Uma implementação, e é esta.** Escala errada não dá erro em lugar nenhum —
 * só mente na tela. O canal oficial gravou um número a menos em tudo por meses
 * e o pior efeito foi `failed → 5`: 38 mensagens que a operadora recusou
 * apareciam como LIDAS, em verde, e o atendente acreditava no envio.
 *
 * Atende dois formatos, porque a Meta usa dois:
 * - `messages` (status da Cloud API): minúsculas — `sent`, `delivered`, `read`,
 *   `failed`.
 * - `history` (`history_context.status`, Coexistência): MAIÚSCULAS — `SENT`,
 *   `DELIVERED`, `READ`, `PLAYED`, `PENDING`, `ERROR`.
 *
 * `PLAYED` é áudio ouvido: para a tela, isso é lida. `PENDING` cai no padrão,
 * que já é 1.
 */
export const mapStatusToAck = (status: string): number => {
  switch (String(status || "").toLowerCase()) {
    case "sent":
      return 2;
    case "delivered":
      return 3;
    case "read":
    case "played":
      return 4;
    case "failed":
    case "error":
      return 0;
    default:
      return 1;
  }
};

export default mapStatusToAck;
