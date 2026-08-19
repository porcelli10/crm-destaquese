/**
 * Nome da sala de tempo real de uma FILA.
 *
 * Fila tem id único no banco, então `queue-<id>-<sufixo>` já pertence a uma
 * empresa só. O atendimento **sem fila** não tem id — e era aí que o nome
 * saía do lugar: `queue-null-pending` é uma sala GLOBAL, e quem entrava nela
 * (todo usuário não-admin com `allTicket: "enabled"`) recebia o payload de
 * qualquer empresa do CRM que tivesse atendimento sem fila.
 *
 * Não aparecia na tela — o nome do EVENTO carrega o `companyId`
 * (`company-9-appMessage`) e o frontend só escuta o da própria empresa —, mas
 * a mensagem do cliente de uma empresa trafegava para o navegador de outra.
 *
 * Por isso a sala do "sem fila" carrega a empresa. Quem entra e quem emite
 * usam esta função: os dois lados ficam no servidor, então não há versão de
 * frontend para acompanhar.
 */
export const salaDeFila = (
  companyId: number | string,
  queueId: number | null | undefined,
  sufixo: string
): string =>
  queueId
    ? `queue-${queueId}-${sufixo}`
    : `company-${companyId}-queue-null-${sufixo}`;

export default salaDeFila;
