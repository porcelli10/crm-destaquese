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
export const PAPEIS_DE_COLUNA = ["scheduled", "no_show", "quote", "closed", "lost", "other"] as const;
/** 'quote' = orçamento enviado, aguardando o cliente (23/11/2026): é o que o painel de Orçamentos conta. */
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

/**
 * Colunas que NASCEM com o papel 'closed' (23/11/2026, decisão do Fabio).
 *
 * "Fechado" e "Serviço finalizado" são coluna de fechamento na base inteira.
 * A régua do relatório já as reconhecia pelo nome, mas só enquanto o papel
 * estava vazio, e a tela do Kanban as mostrava como "não definido". Gravando o
 * papel, a escolha fica à vista em "Esta coluna significa" e não depende mais
 * do regex.
 *
 * Nome EXATO (sem maiúscula, acento nem espaço sobrando): "Fechado sem
 * sucesso" e "Serviço finalizado - Jupi" não entram aqui, e o regex continua
 * cuidando delas.
 */
const NOMES_QUE_NASCEM_FECHAMENTO = new Set(["fechado", "servico finalizado"]);

const nomeNormalizado = (nome: unknown): string =>
  String(nome ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

export const papelPadraoPeloNome = (nome: unknown): PapelDeColuna | null =>
  NOMES_QUE_NASCEM_FECHAMENTO.has(nomeNormalizado(nome)) ? "closed" : null;
