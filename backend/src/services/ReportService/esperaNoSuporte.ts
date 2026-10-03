import { NOME_DA_ETIQUETA_DE_SUPORTE } from "../../helpers/etiquetaDeSuporte";

/**
 * Quanto tempo o lead fica na coluna "Suporte" sem ninguém responder.
 *
 * A coluna Suporte é a fila de handoff: é para lá que o agente de IA move o
 * card quando desiste e precisa de gente (`moverNegocioPorEvento(..., "suporte")`),
 * e é a mesma etiqueta que decide a aba Suporte da lista de atendimentos.
 *
 * O nome vem de `RemoverEtiquetaDeSuporteService` — a mesma constante que o
 * botão Retornar usa. Uma segunda régua faria a aba mostrar um ticket que este
 * relatório não conta, e ninguém entenderia por quê.
 */

/**
 * SÃO DUAS PERGUNTAS, e uma resposta só mentiria nas duas.
 *
 * Medido na produção em 2026-08-20, nos 970 cards que estão na coluna:
 *
 * | situação | cards | com resposta humana |
 * |----------|-------|---------------------|
 * | closed   |  567  | 100                 |
 * | open     |  328  | 266                 |
 * | pending  |   75  |   2                 |
 *
 * Ou seja: **estar na coluna não quer dizer estar esperando**. A operação não
 * esvazia o Suporte depois de atender — na Jacell, 46 dos 47 cards já tinham
 * resposta. Um cartão de "tempo na coluna" diria que a IBTECH tem 511 leads
 * parados há 183h, quando a maioria já foi atendida e só ninguém moveu o card.
 *
 * Daí:
 *   - ESPERA  → de quem entrou na coluna e FOI respondido: quanto demorou.
 *   - PARADOS → quem ainda não teve resposta humana e não está fechado.
 */

/** Quando a coluna passou a ser carimbada (1ª linha de `TicketTags`). */
export const INICIO_DA_ESPERA = "2026-07-22";

/**
 * A guarda desta métrica NÃO descarta `importedHistory` — e aqui isso é o
 * certo, ao contrário do resto do relatório.
 *
 * O `GUARDA_DE_ENVIO` de `canalDeResposta` descarta mensagem importada porque
 * lá a âncora é a **abertura do ticket**: conversa antiga anexada a um
 * atendimento real entraria como se fosse dele. Aqui a âncora é muito mais
 * apertada — a **entrada na coluna Suporte** —, e uma mensagem datada DEPOIS
 * do handoff é uma resposta que aconteceu depois do handoff, tenha ela chegado
 * ao banco por webhook ou por importação. O `>= entrada` já faz o trabalho que
 * o `importedHistory` fazia.
 *
 * O sintoma, medido em 2026-08-20 na IBTECH: o cartão dizia **18 parados** e a
 * operação via 6. Os 12 excedentes tinham resposta de gente — *"Jonazio, seu
 * equipamento ainda está..."* assinado pela Jamili, orçamento da Nathalye — e
 * todas invisíveis por estarem marcadas `importedHistory`, porque a conversa
 * do Igor veio do CRM antigo em 18/08. Não era histórico velho colado num
 * ticket: eram as respostas reais daqueles dias, que só existem aqui porque
 * foram importadas.
 *
 * **Só a IBTECH muda.** Conferido nas 10 empresas com carimbo na coluna: nas
 * outras nove o número é idêntico com e sem o filtro, porque não têm
 * importação grande. É o tipo de defeito que aparece numa empresa só e por isso
 * passa por "o relatório está esquisito".
 */
const RESPONDEU_DEPOIS_DO_HANDOFF = (m: string): string =>
  `${m}."fromMe" AND ${m}."origin" IN ('user', 'phone')`;

/**
 * O instante em que o card entrou na coluna Suporte, por ticket.
 *
 * **O carimbo é o `TicketTags.createdAt`, e ele só existe enquanto o card está
 * lá**: o `SetTicketKanbanColumnService` apaga a linha ao mover para outra
 * coluna. Quem já saiu do Suporte não entra em conta nenhuma — não há histórico
 * de coluna neste banco.
 *
 * Na prática a perda é pequena, e isso foi medido: dos 1.160 cards em colunas
 * do Kanban, **970 estão em Suporte**. A operação quase não move cards para
 * fora. Mas a tela diz isso, em vez de deixar o número parecer completo.
 */
export const ENTRADA_NO_SUPORTE = (alias = "Ticket"): string => `(
  SELECT max(tts."createdAt") FROM "TicketTags" tts
    JOIN "Tags" tgs ON tgs."id" = tts."tagId"
   WHERE tts."ticketId" = "${alias}"."id"
     AND lower(btrim(tgs."name")) = '${NOME_DA_ETIQUETA_DE_SUPORTE}'
)`;

/**
 * A primeira resposta HUMANA depois de o card entrar na coluna.
 *
 * `>= entrada` é o ponto: resposta anterior não conta. O lead foi mandado para
 * o Suporte justamente porque precisava de gente — o que veio antes disso é a
 * conversa que levou ao handoff, não o atendimento dele.
 *
 * Humana é `origin IN ('user','phone')`: o painel e o eco da Coexistência. A
 * IA (`ai`) e o envio automático (`system`) ficam de fora de propósito — a
 * pergunta é quanto tempo o cliente esperou por uma PESSOA. `origin` nulo
 * também fica fora: é resposta anterior a 07/08/2026, e não dá para afirmar que
 * foi gente.
 *
 * A guarda é `RESPONDEU_DEPOIS_DO_HANDOFF`, e não o `GUARDA_DE_ENVIO` do resto
 * do relatório: ver lá em cima por que a mensagem importada CONTA aqui.
 */
export const PRIMEIRA_RESPOSTA_HUMANA = (alias = "Ticket"): string => `(
  SELECT min(msup."createdAt") FROM "Messages" msup
   WHERE msup."ticketId" = "${alias}"."id"
     AND msup."companyId" = "${alias}"."companyId"
     AND ${RESPONDEU_DEPOIS_DO_HANDOFF("msup")}
     AND msup."createdAt" >= ${ENTRADA_NO_SUPORTE(alias)}
)`;

/**
 * Está parado no Suporte AGORA: entrou na coluna, ninguém respondeu e o
 * atendimento não foi fechado.
 *
 * `status <> 'closed'` carrega sozinho a maior correção desta métrica: são
 * **567 cards fechados** parados na coluna, e sem esta condição eles dominariam
 * o número. Atendimento fechado não está esperando ninguém — só ninguém moveu
 * o card.
 */
/*
 * "Passou pela coluna Suporte" é perguntado com uma subconsulta SOLTA (sem
 * referência ao ticket de fora): o Postgres a resolve UMA vez e descarta quase
 * todos os atendimentos antes de tocar em Messages. Com a versão amarrada ao
 * ticket (`ENTRADA_NO_SUPORTE(...) IS NOT NULL`), ele a avaliava para cada
 * atendimento da empresa — medido em 2026-10-03 na maior delas: 380 ms contra
 * 7 ms, e o filtro "só os parados" (que não corta por data) levava 4,9 s.
 * O resultado é o mesmo: quem não tem o vínculo não tem data de entrada.
 */
export const PARADO_NO_SUPORTE = (alias = "Ticket"): string => `(
  "${alias}"."status" <> 'closed'
  AND "${alias}"."id" IN (
    SELECT ttp."ticketId" FROM "TicketTags" ttp
      JOIN "Tags" tgp ON tgp."id" = ttp."tagId"
     WHERE lower(btrim(tgp."name")) = '${NOME_DA_ETIQUETA_DE_SUPORTE}'
  )
  AND ${PRIMEIRA_RESPOSTA_HUMANA(alias)} IS NULL
)`;

/** Os valores que o filtro da tela aceita. */
export type FiltroDeEspera = "waiting";

export const toFiltroDeEspera = (value: any): FiltroDeEspera | null =>
  String(value ?? "").toLowerCase() === "waiting" ? "waiting" : null;

/** A condição do filtro, sobre a MESMA expressão do cartão. */
export const condicaoDeEspera = (
  _filtro: FiltroDeEspera,
  alias = "Ticket"
): string => PARADO_NO_SUPORTE(alias);

/**
 * A espera de cada ticket, calculada UMA vez.
 *
 * As expressões acima são correlacionadas: usadas direto nos seis agregados do
 * resumo, o Postgres as avalia seis vezes por ticket. Medido na IBTECH (1.287
 * atendimentos em agosto, 446 mil mensagens): **5,0 s**. Com esta CTE, os
 * mesmos números saem em uma passada — e a busca em `Messages`, que é a parte
 * cara, só acontece para quem tem carimbo de entrada na coluna (34 dos 1.287).
 *
 * Mesma ideia do `enviosCte` logo ao lado, e pelo mesmo motivo.
 *
 * `filteredCte` precisa ter `id`, `status` e `createdAt`.
 */
export const esperaCte = (
  filteredCte = "filtered",
  filaCte = "filaAgora",
  // Ver `messageTimesCtes`: é o que faz a leitura usar o índice.
  companyId?: number
): string => `
    sup AS (
      -- JOIN e não subconsulta correlacionada: assim a entrada na coluna sai de
      -- UMA passada sobre TicketTags, e o INNER JOIN já descarta quem nunca
      -- passou por lá — na IBTECH isso leva o passo seguinte de 1.287 tickets
      -- para 236, e é o passo seguinte que toca em Messages, a tabela cara.
      --
      -- ## A base é o recorte SEM DATA, e isso é o conserto de 2026-08-25
      --
      -- "Quem está esperando AGORA" não tem período: um card parado desde
      -- julho continua parado quando se olha agosto. Nascendo de \`filtered\`,
      -- ele sumia — e o cartão envelhecia justamente no caso que ele existe
      -- para denunciar. Medido no dia: a RaphaTech tinha **18** parados de
      -- verdade e o relatório de agosto mostrava **16**; a Word Tech, 1 contra
      -- 0.
      --
      -- \`no_periodo\` preserva o recorte para os dois números que SÃO do
      -- período (a espera de quem já foi respondido e a amostra dela). Assim
      -- as duas perguntas convivem numa passada só, em vez de duas varreduras
      -- de \`Messages\`.
      SELECT f."id" AS "ticketId", f."status", f."createdAt",
             max(tts."createdAt") AS "entrada",
             bool_or(p."id" IS NOT NULL) AS "no_periodo"
      FROM ${filaCte} f
      JOIN "TicketTags" tts ON tts."ticketId" = f."id"
      JOIN "Tags" tgs ON tgs."id" = tts."tagId"
                     AND lower(btrim(tgs."name")) = '${NOME_DA_ETIQUETA_DE_SUPORTE}'
      LEFT JOIN ${filteredCte} p ON p."id" = f."id"
      GROUP BY 1, 2, 3
    ),
    supw AS (
      -- LEFT JOIN + min() agregado, e não um \`(SELECT min(...))\` correlacionado.
      --
      -- Correlacionado, o Postgres faz UMA busca por ticket: medido na IBTECH,
      -- 236 laços a 1,2 ms = 289 ms, o segundo item mais caro do relatório
      -- inteiro. Em agregado é uma passada só, e o LEFT JOIN preserva quem não
      -- tem resposta — que é justamente quem a métrica de "parados" conta.
      SELECT s."ticketId", s."status", s."entrada", s."no_periodo",
             min(msup."createdAt") AS "resposta"
      FROM sup s
      LEFT JOIN "Messages" msup
             ON msup."ticketId" = s."ticketId"
            ${companyId ? `AND msup."companyId" = ${Number(companyId)}` : ""}
            AND ${RESPONDEU_DEPOIS_DO_HANDOFF("msup")}
            AND msup."createdAt" >= s."entrada"
      GROUP BY 1, 2, 3, 4
    )`;

/**
 * Os seis números do resumo, lidos da CTE. Ver `esperaCte`.
 *
 * A espera de quem foi respondido sai em MINUTOS e a de quem ainda espera em
 * HORAS: a primeira tem mediana de 2 a 127 min, e a segunda chega a 702 h
 * (29 dias) — a mesma grandeza nos dois lugares deixaria um dos dois ilegível.
 */
export const esperaSelect = (): string => `
      -- Estes DOIS são do período: descrevem o que aconteceu na janela.
      (SELECT percentile_cont(0.5) WITHIN GROUP (
         ORDER BY EXTRACT(EPOCH FROM (w."resposta" - w."entrada")) / 60)
         FROM supw w WHERE w."resposta" IS NOT NULL
                       AND w."no_periodo") AS "supportWaitMedian",
      (SELECT count(*) FROM supw w WHERE w."resposta" IS NOT NULL
                                     AND w."no_periodo") AS "supportWaitSample",
      -- Estes TRÊS são do AGORA, e por isso ignoram o período: quem está
      -- parado desde julho continua parado quando se olha agosto.
      (SELECT count(*) FROM supw w
        WHERE w."resposta" IS NULL AND w."status" <> 'closed') AS "supportWaiting",
      (SELECT percentile_cont(0.5) WITHIN GROUP (
         ORDER BY EXTRACT(EPOCH FROM (now() - w."entrada")) / 3600)
         FROM supw w WHERE w."resposta" IS NULL AND w."status" <> 'closed'
      ) AS "supportWaitingMedian",
      (SELECT max(EXTRACT(EPOCH FROM (now() - w."entrada")) / 3600) FROM supw w
        WHERE w."resposta" IS NULL AND w."status" <> 'closed') AS "supportWaitingWorst",`;
