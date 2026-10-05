import { NOMES_POR_CAMPO } from "../ServiceOrderServices/camposDaOsPelaFicha";
import { chaveDeCampo } from "../ContactAgentFieldServices/fichaDoAgente";
import { expressaoSemAcento, semAcento } from "../../helpers/buscaSemAcento";

/**
 * "O que foi agendado?" — produto e marca dos atendimentos que viraram
 * agendamento.
 *
 * A fonte são os CAMPOS DO CARD (`TicketCustomFields`), que o agente de IA
 * grava no mesmo POST da "Data de agendamento": "Tipo de equipamento",
 * "Marca" e "Modelo". Medido na produção em 2026-10-05, nos 1.696 agendados da
 * base: 857 têm o tipo, 620 a marca e 595 o modelo. A ficha do contato
 * (`ContactAgentFields`) fica de fora de propósito — ela é do CONTATO, não do
 * agendamento (o mesmo cliente agenda a geladeira hoje e o fogão no mês que
 * vem), e cobria 4 casos.
 *
 * Os NOMES aceitos são os mesmos da O.S. automática (`NOMES_POR_CAMPO`): uma
 * segunda lista divergiria, e a O.S. nasceria com uma marca que o relatório
 * não conta.
 *
 * "Produto" aqui é o TIPO de equipamento (celular, notebook, refrigerador) —
 * é o nível em que dá para somar. O modelo ("S23 Ultra") sai só por linha, na
 * lista de atendimentos.
 */

const literais = (nomes: readonly string[]): string[] =>
  nomes.map(n => chaveDeCampo(n).replace(/'/g, "''"));

const NOMES = {
  produto: literais(NOMES_POR_CAMPO.equipmentType),
  marca: literais(NOMES_POR_CAMPO.brand),
  modelo: literais(NOMES_POR_CAMPO.model)
};

const TODOS = [...NOMES.produto, ...NOMES.marca, ...NOMES.modelo];

/**
 * O primeiro alias preenchido, na ordem de preferência. `max()` porque a
 * tabela não tem índice único por (ticket, nome): duas linhas do mesmo campo
 * não podem virar dois agendamentos.
 */
const primeiro = (nomes: string[]): string =>
  `coalesce(${nomes.map(n => `max(c.v) FILTER (WHERE c.n = '${n}')`).join(", ")})`;

/**
 * Os campos de equipamento, já normalizados, de uma empresa (ou de N tickets).
 *
 * `'\\s+'` com DUAS barras: com uma só o template literal entrega `'s+'` ao
 * Postgres, e `[[:space:]]` casaria com o `:nome` das replacements do
 * Sequelize. As duas armadilhas já custaram um deploy neste projeto.
 */
const camposSql = (condicao: string): string => `
        SELECT "ticketId",
               lower(regexp_replace(btrim("name"), '\\s+', ' ', 'g')) AS n,
               regexp_replace(btrim("value"), '\\s+', ' ', 'g') AS v
          FROM "TicketCustomFields"
         WHERE ${condicao}
           AND btrim(coalesce("value", '')) <> ''`;

/**
 * Produto, marca e modelo resolvidos UMA vez por atendimento agendado.
 * Depende da CTE `agend` (ver `agendamentoCte`). O `companyId` entra na
 * leitura de `TicketCustomFields` para não varrer os campos de todas as
 * empresas a cada relatório.
 */
export const equipamentoCte = (companyId: number): string => `
    equip AS (
      SELECT a."ticketId",
             ${primeiro(NOMES.produto)} AS produto,
             ${primeiro(NOMES.marca)} AS marca,
             ${primeiro(NOMES.modelo)} AS modelo
      FROM agend a
      JOIN (${camposSql(`"companyId" = ${Number(companyId) || 0}`)}
      ) c ON c."ticketId" = a."ticketId"
      WHERE a."agendou"
        AND c.n IN (${TODOS.map(n => `'${n}'`).join(", ")})
      GROUP BY 1
    )`;

/**
 * A cobertura e a repartição. Agrupa sem diferenciar maiúscula nem acento
 * ("consul", "Consul" e "Cônsul" são a mesma marca) e rotula com a grafia
 * mais usada. Sinônimo NÃO é juntado: o valor é texto livre do agente, e
 * "geladeira" e "refrigerador" continuam em linhas separadas.
 */
export const equipamentoSelect = (): string => `
      (SELECT count(*) FROM equip WHERE produto IS NOT NULL) AS "scheduledWithProduct",
      (SELECT count(*) FROM equip WHERE marca IS NOT NULL) AS "scheduledWithBrand",
      (SELECT coalesce(json_agg(eq ORDER BY eq.total DESC), '[]'::json) FROM (
        SELECT mode() WITHIN GROUP (ORDER BY e.produto) AS produto,
               mode() WITHIN GROUP (ORDER BY e.marca) AS marca,
               count(*) AS total
        FROM equip e
        WHERE e.produto IS NOT NULL OR e.marca IS NOT NULL
        GROUP BY ${expressaoSemAcento("e.produto")}, ${expressaoSemAcento("e.marca")}
      ) eq) AS "scheduledByEquipment",`;

/** Por linha da tabela: os três campos dos atendimentos da página. */
export const equipamentoPorTicketSql = (ticketIds: number[]): string => `
  SELECT c."ticketId" AS id,
         ${primeiro(NOMES.produto)} AS produto,
         ${primeiro(NOMES.marca)} AS marca,
         ${primeiro(NOMES.modelo)} AS modelo
    FROM (${camposSql(
      `"ticketId" IN (${ticketIds.map(Number).filter(Number.isFinite).join(",") || "0"})`
    )}
    ) c
   WHERE c.n IN (${TODOS.map(n => `'${n}'`).join(", ")})
   GROUP BY 1`;

export interface AgendamentoPorEquipamento {
  product: string | null;
  brand: string | null;
  total: number;
}

/**
 * Nomes diferentes para o MESMO produto: a chave é o nome que a tabela mostra,
 * a lista são os que caem nele. Comparação sem maiúscula e sem acento.
 *
 * Lista explícita, e não uma regra de semelhança: o valor é texto livre do
 * agente, e juntar por aproximação somaria "forno" com "forno micro-ondas".
 * Vale só para a SOMA — a linha do atendimento continua mostrando o que foi
 * escrito no card.
 */
export const SINONIMOS_DE_PRODUTO: Record<string, string[]> = {
  geladeira: ["refrigerador"],
  "micro-ondas": ["microondas", "micro ondas"]
};

/** O mesmo para a marca — aqui quase sempre é erro de grafia. */
export const SINONIMOS_DE_MARCA: Record<string, string[]> = {
  Electrolux: ["Eletrolux"]
};

const chave = (texto: string | null): string =>
  semAcento(String(texto || "")).replace(/\s+/g, " ").trim();

const indexar = (sinonimos: Record<string, string[]>): Map<string, string> => {
  const mapa = new Map<string, string>();
  Object.entries(sinonimos).forEach(([nome, outros]) => {
    [nome, ...outros].forEach(s => mapa.set(chave(s), nome));
  });
  return mapa;
};

const PRODUTOS = indexar(SINONIMOS_DE_PRODUTO);
const MARCAS = indexar(SINONIMOS_DE_MARCA);

/** O nome sob o qual o produto é somado; o próprio texto quando não há sinônimo. */
export const produtoCanonico = (produto: string | null): string | null =>
  produto ? PRODUTOS.get(chave(produto)) || produto : null;

/** Idem para a marca. */
export const marcaCanonica = (marca: string | null): string | null =>
  marca ? MARCAS.get(chave(marca)) || marca : null;

export const resumirEquipamentos = (linhas: any): AgendamentoPorEquipamento[] => {
  const porPar = new Map<string, AgendamentoPorEquipamento>();

  (Array.isArray(linhas) ? linhas : []).forEach((l: any) => {
    const product = produtoCanonico(l.produto || null);
    const brand = marcaCanonica(l.marca || null);
    const id = `${chave(product)}|${chave(brand)}`;
    const atual = porPar.get(id) || { product, brand, total: 0 };
    atual.total += Number(l.total) || 0;
    porPar.set(id, atual);
  });

  // A ordem do banco deixa de valer depois de somar os sinônimos.
  return [...porPar.values()].sort((a, b) => b.total - a.total);
};
