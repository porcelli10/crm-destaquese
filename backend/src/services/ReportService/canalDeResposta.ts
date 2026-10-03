/**
 * Por onde a resposta foi digitada: pelo CRM ou pelo app do celular.
 *
 * `Messages.origin` já guarda isso desde 2026-08-07 (ver `helpers/autorDaMensagem`):
 * `user` é uma pessoa escrevendo pelo painel e `phone` é o eco da Coexistência —
 * a mensagem que saiu do WhatsApp Business do aparelho e a Meta devolve no
 * field `smb_message_echoes`. O que faltava era ler.
 *
 * Medido na produção em 2026-08-19, mensagens enviadas nos últimos 30 dias:
 *
 * | Empresa                  | Celular | CRM |
 * |--------------------------|---------|-----|
 * | Tupa - Distribuidora     |  11.681 |  15 |
 * | Maycon - Loja Conectados |   5.409 | 174 |
 * | Vini - MacPhone          |   5.037 | 220 |
 * | Raphael - RaphaTech      |   4.759 | 376 |
 * | Alex Cell, Heisentech, Referência Cell, Ótica Ipês | 9.020 | **0** |
 *
 * ## Não dá para dizer QUEM respondeu pelo celular
 *
 * Das 41.210 mensagens `phone` daquele recorte, **zero** têm `userId`: o eco
 * não traz identidade — quem fala é o número, não uma pessoa cadastrada. E só
 * 566 dos 4.357 atendimentos tocados pelo celular têm dono no CRM (13%);
 * mesmo neles o dono é quem assumiu no painel, não necessariamente quem pegou
 * o aparelho.
 *
 * Por isso a quebra por pessoa existe **só do lado CRM**. Creditar o celular
 * ao dono do ticket cobriria 13% dos casos e apontaria o nome errado nos
 * outros — um relatório que aponta a pessoa errada é pior do que um que não
 * aponta nome nenhum.
 *
 * ## A guarda que impede o gráfico de mentir
 *
 * `GravarMensagemDoHistorico` (a importação de 180 dias da Coexistência) grava
 * as mensagens antigas com `origin: "phone"` e **não** marca
 * `Messages.importedHistory`. Conferido: 34.958 dessas mensagens estão
 * anexadas a atendimentos REAIS, com data anterior à abertura do ticket —
 * 11.052 só em julho.
 *
 * Contadas como resposta, meses de conversa do aparelho entrariam num
 * atendimento aberto ontem e o celular apareceria maior do que é. É a mesma
 * armadilha que `messageTimes` documenta, com a diferença de que lá o filtro
 * por `importedHistory` resolve e aqui **não resolve** — a coluna está `false`.
 *
 * Daí as três condições de `GUARDA_DE_ENVIO`, e a terceira é a que importa:
 * **mensagem anterior à abertura do próprio ticket é história anexada, não
 * atendimento.** Ela vale sem depender do filtro de datas da tela.
 */

/** O que o filtro da tela aceita. Lista fechada: entra em SQL cru. */
export const CANAIS_DE_RESPOSTA = ["phone", "crm", "both", "none"] as const;


export type CanalDeResposta = typeof CANAIS_DE_RESPOSTA[number];

/**
 * Como um atendimento é classificado. Os quatro primeiros são o que o filtro
 * pergunta; `ai` e `unknown` existem porque o resumo tem de fechar com o total.
 *
 * `unknown` é o atendimento cuja única resposta é anterior a 2026-08-07,
 * quando a coluna não existia. Ele não vira "IA" nem "celular" — não sabemos,
 * e chutar encheria uma barra com o que é ausência de dado.
 */
export type ClasseDeAtendimento =
  | "phone"
  | "crm"
  | "both"
  | "ai"
  | "unknown"
  | "imported"
  | "none";

export const CLASSES_DE_ATENDIMENTO: ClasseDeAtendimento[] = [
  "phone",
  "crm",
  "both",
  "ai",
  "unknown",
  "imported",
  "none"
];

/**
 * O que conta como resposta daquele atendimento.
 *
 * `m` é o alias das mensagens e `t` o do ticket. A terceira condição é a
 * defesa contra o histórico da Coexistência descrita no topo — sem ela o
 * celular fica inflado em dezenas de milhares de mensagens.
 */
export const GUARDA_DE_ENVIO = (m: string, t: string): string =>
  `${m}."fromMe" AND NOT ${m}."importedHistory" AND ${m}."createdAt" >= ${t}."createdAt"`;

/**
 * Duas CTEs, uma varredura só de `Messages`:
 *
 * - `envm` — cada resposta do recorte, com autoria, autor e data. É dela que
 *   saem o gráfico por dia e a tabela por atendente.
 * - `env`  — o mesmo, somado por atendimento. É dela que sai a classificação.
 *
 * Separá-las em duas consultas custaria duas varreduras da tabela mais cara do
 * banco (446 mil linhas só na empresa 9) para responder a mesma pergunta.
 *
 * `filteredCte` é o nome da CTE de quem chama, com pelo menos `id` e
 * `createdAt` dos tickets.
 */
export const enviosCte = (
  filteredCte = "filtered",
  // Ver `messageTimesCtes`: é o que faz a leitura usar o índice.
  companyId?: number
): string => `
    envm AS (
      SELECT m."ticketId", m."origin", m."userId", m."createdAt",
             (${GUARDA_DE_ENVIO("m", "f")}) AS vale
      FROM "Messages" m
      JOIN ${filteredCte} f ON f."id" = m."ticketId"
      WHERE m."fromMe"${companyId ? ` AND m."companyId" = ${Number(companyId)}` : ""}
    ),
    env AS (
      SELECT "ticketId",
             count(*) FILTER (WHERE vale AND "origin" = 'phone')  AS celular,
             count(*) FILTER (WHERE vale AND "origin" = 'user')   AS crm,
             count(*) FILTER (WHERE vale AND "origin" = 'ai')     AS ia,
             count(*) FILTER (WHERE vale AND "origin" = 'system') AS sistema,
             count(*) FILTER (WHERE vale AND "origin" IS NULL)    AS sem_autoria,
             -- Resposta que existe mas NÃO é atendimento desta operação:
             -- veio por importação (o histórico do CRM antigo, o export do
             -- agente) ou é anterior à abertura do próprio ticket.
             count(*) FILTER (WHERE NOT vale) AS fora,
             count(*) FILTER (WHERE vale) AS enviadas
      FROM envm
      GROUP BY 1
    )`;

/**
 * A classificação, em UMA implementação.
 *
 * O resumo (milhares de tickets) e a coluna da tabela (30 por página) passam
 * pela mesma expressão. Duas classificações divergiriam, e a divergência
 * apareceria como "o cartão diz 1.651 pelo celular e a linha ao lado diz
 * Misto".
 *
 * **`both` vem primeiro de propósito.** Invertendo, todo atendimento em que a
 * pessoa começou no celular e terminou no painel contaria como celular, e a
 * adoção do CRM ficaria pessimista justamente nos casos que provam que o CRM
 * está sendo usado. Tem teste.
 *
 * **`imported` vem por último, e existe para a tela não mentir.** Medido na
 * IBTECH em 19/08/2026: dos 1.235 atendimentos abertos em agosto, **1.231 têm
 * resposta** — e só 49 têm resposta enviada por aqui; o resto veio da
 * importação do export do agente. Sem esta classe, a tela diria "1.186 sem
 * resposta" para conversas que o cliente respondeu, e o gestor procuraria um
 * problema de atendimento que não existe.
 */
export const CLASSE_SQL = (
  celular: string,
  crm: string,
  ia: string,
  semAutoria: string,
  fora: string
): string => `
      CASE WHEN coalesce(${celular}, 0) > 0 AND coalesce(${crm}, 0) > 0 THEN 'both'
           WHEN coalesce(${celular}, 0) > 0 THEN 'phone'
           WHEN coalesce(${crm}, 0) > 0 THEN 'crm'
           WHEN coalesce(${ia}, 0) > 0 THEN 'ai'
           WHEN coalesce(${semAutoria}, 0) > 0 THEN 'unknown'
           WHEN coalesce(${fora}, 0) > 0 THEN 'imported'
           ELSE 'none' END`;

/** Existe alguma resposta com aquela autoria neste atendimento? */
const existeEnvio = (alias: string, origem: string): string =>
  `EXISTS (SELECT 1 FROM "Messages" m_c
             WHERE m_c."ticketId" = "${alias}"."id"
               AND m_c."companyId" = "${alias}"."companyId"
               AND ${GUARDA_DE_ENVIO("m_c", `"${alias}"`)}
               AND m_c."origin" = '${origem}')`;

/**
 * A condição do FILTRO da tela, para o `buildWhere`.
 *
 * Mesma guarda da CTE, pela mesma razão de o `buildWhere` ter uma
 * implementação só: filtrar "só pelo celular" e o cartão mostrar outro número
 * é o tipo de contradição que faz o relatório perder a confiança.
 */
export const condicaoDeCanal = (
  canal: CanalDeResposta,
  alias = "Ticket"
): string => {
  const celular = existeEnvio(alias, "phone");
  const crm = existeEnvio(alias, "user");

  if (canal === "both") return `${celular} AND ${crm}`;
  if (canal === "phone") return `${celular} AND NOT ${crm}`;
  if (canal === "crm") return `${crm} AND NOT ${celular}`;
  return `NOT ${celular} AND NOT ${crm}`;
};

/** Query string é texto de fora: ou é um dos quatro, ou não entra. */
export const toCanalDeResposta = (value: any): CanalDeResposta | null => {
  const canal = String(value ?? "").toLowerCase();
  return CANAIS_DE_RESPOSTA.includes(canal as CanalDeResposta)
    ? (canal as CanalDeResposta)
    : null;
};

export interface ResumoDeCanais {
  phone: number;
  crm: number;
  both: number;
  ai: number;
  unknown: number;
  imported: number;
  none: number;
}

/**
 * [{ classe, total }] do Postgres para um objeto com as seis classes.
 *
 * Classe que não veio é **0**, e não ausente: a tela divide por esses números
 * para mostrar percentual, e `undefined` viraria "NaN%" numa empresa que
 * simplesmente não teve nenhum atendimento daquele tipo.
 */
export const resumirCanais = (
  linhas: any[] | null | undefined
): ResumoDeCanais => {
  const resumo: ResumoDeCanais = {
    phone: 0,
    crm: 0,
    both: 0,
    ai: 0,
    unknown: 0,
    imported: 0,
    none: 0
  };

  (linhas || []).forEach(linha => {
    const classe = String(linha?.classe ?? "") as ClasseDeAtendimento;
    if (CLASSES_DE_ATENDIMENTO.includes(classe)) {
      resumo[classe] = Number(linha?.total) || 0;
    }
  });

  return resumo;
};
