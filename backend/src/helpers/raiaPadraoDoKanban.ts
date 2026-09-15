import { semAcento } from "./buscaSemAcento";

/*
 * A primeira coluna do quadro do Kanban — "Em aberto" — NÃO é uma etiqueta
 * cadastrada. É a raia padrão (`lane0` em `pages/Kanban`): onde cai o card que
 * não está em coluna nenhuma. Não existe linha em `Tags` com esse nome em
 * empresa nenhuma, e `SetTicketStageService` a representa como `tagId: null`.
 *
 * Quem integra pela API não sabe disso — ele lê "Em aberto" no quadro e manda
 * `column: "Em aberto"`, e a busca por `Tag` responde "coluna não encontrada"
 * para uma coluna que está na frente dele. Levantado pelo Fabio em
 * 2026-09-15, no primeiro dia do `/api/kanban/card`.
 *
 * Os nomes são os que a tela escreve nos três idiomas (`kanban.open` em
 * pt/en/es), comparados sem acento, sem maiúscula e sem espaço nas pontas —
 * a mesma régua do modelo de pipeline. "Aberto" sozinho entra porque é como o
 * comentário do próprio Kanban chama a raia.
 */
const NOMES_DA_RAIA_PADRAO = new Set([
  "em aberto",
  "aberto",
  "abertos",
  "open",
  "abierto",
  "pendiente"
]);

export const ehRaiaPadraoDoKanban = (nome: unknown): boolean =>
  NOMES_DA_RAIA_PADRAO.has(semAcento(String(nome ?? "")).trim());

export default ehRaiaPadraoDoKanban;
