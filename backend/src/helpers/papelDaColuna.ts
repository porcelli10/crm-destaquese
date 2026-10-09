/**
 * O PAPEL de uma coluna do Kanban para os relatórios (09/10/2026).
 *
 * A pessoa declara na tela do Kanban o que a coluna SIGNIFICA; o relatório lê
 * o papel antes do nome. O nome continua valendo como fallback para quem não
 * configurou — "Agendado", "Serviço finalizado", "Não compareceu" seguem
 * funcionando sozinhos.
 *
 * Lista FECHADA: o valor entra em SQL por interpolação. Qualquer coisa fora
 * daqui é recusada no `UpdateService`.
 */
export const PAPEIS_DE_COLUNA = ["scheduled", "no_show", "closed", "lost", "other"] as const;
/** 'other' = "outra coisa": a coluna NÃO é nada disso, mesmo que o nome pareça (IBTECH: "Não compareceu" é "cliente sumiu"). */
export type PapelDeColuna = (typeof PAPEIS_DE_COLUNA)[number];

export const toPapelDeColuna = (value: any): PapelDeColuna | null => {
  const v = String(value ?? "").trim().toLowerCase();
  return (PAPEIS_DE_COLUNA as readonly string[]).includes(v) ? (v as PapelDeColuna) : null;
};

/** `tg."papel" = 'closed'` — sobre um alias de `Tags`. */
export const TEM_PAPEL_SQL = (tagAlias: string, papel: PapelDeColuna): string =>
  `${tagAlias}."papel" = '${papel}'`;

/**
 * O id da coluna de DESTINO num evento `column_changed`, para juntar com
 * `Tags` e ler o papel. O payload guarda `toTagId` como número; `->>` devolve
 * texto e o cast é o que permite o JOIN. NULL quando o card saiu de toda
 * coluna (toTagId null).
 */
export const TO_TAG_ID_SQL = (eventAlias: string): string =>
  `NULLIF(${eventAlias}."payload"->>'toTagId', '')::int`;
