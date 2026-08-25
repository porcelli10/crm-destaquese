import "../bootstrap";
import "../database";

import { QueryTypes } from "sequelize";

import sequelize from "../database";
import { NOME_DA_ETIQUETA_DE_SUPORTE } from "../helpers/etiquetaDeSuporte";
import { logger } from "../utils/logger";

/**
 * Tira da coluna **Suporte** os atendimentos que já estão FECHADOS.
 *
 * ## Por que existe
 *
 * Até 2026-08-25, finalizar um atendimento não mexia na etiqueta de Suporte —
 * só aceitar e devolver mexiam. A consequência foi a coluna virar depósito:
 * medido no dia, **244 cards na coluna e 169 (69%) já fechados**. Na Loja
 * Conectados eram 46 cards e **os 46 fechados**, ou seja, uma coluna chamada
 * Suporte anunciando 46 pessoas na fila quando não havia nenhuma.
 *
 * O `UpdateTicketService` passou a limpar no ato do encerramento. Este script
 * é o acerto do passado — sem ele a coluna só se limparia conforme os
 * atendimentos fossem reabertos e fechados de novo, o que nunca acontece com
 * quem já foi resolvido.
 *
 * ```bash
 * node dist/scripts/limparSuporteDeFechados.js [companyId] [--simular]
 * ```
 *
 * ## O que ele NÃO toca
 *
 * - **Atendimento aberto ou pendente.** Esses são a fila de verdade, e é para
 *   eles que a coluna existe.
 * - **As outras etiquetas.** Só a de Suporte sai; "Agendado", "Fechado" e as
 *   demais são etapas do funil, e apagá-las jogaria fora onde o lead estava.
 * - **`Tickets.updatedAt`.** O `DELETE` é em `TicketTags`, então a linha do
 *   ticket não é escrita — a lista de atendimentos ordena por `updatedAt`, e
 *   mexer nele faria centenas de conversas antigas pularem para o topo.
 * - **A linha do tempo.** O registro de que o atendimento passou pelo suporte
 *   está em `TicketEvents` e continua lá.
 */

const empresaAlvo = process.argv[2] ? Number(process.argv[2]) : null;
const simular = process.argv.includes("--simular");

const CONSULTA = `
  SELECT tt."ticketId", t."companyId", c."name" AS empresa
    FROM "TicketTags" tt
    JOIN "Tags" tg ON tg."id" = tt."tagId"
                  AND lower(btrim(tg."name")) = :nomeDaEtiqueta
    JOIN "Tickets" t ON t."id" = tt."ticketId"
    JOIN "Companies" c ON c."id" = t."companyId"
   WHERE t."status" = 'closed'
     ${empresaAlvo ? 'AND t."companyId" = :empresa' : ""}
   ORDER BY t."companyId", tt."ticketId"
`;

(async () => {
  const alvos: any[] = await sequelize.query(CONSULTA, {
    type: QueryTypes.SELECT,
    replacements: {
      nomeDaEtiqueta: NOME_DA_ETIQUETA_DE_SUPORTE,
      ...(empresaAlvo ? { empresa: empresaAlvo } : {})
    }
  });

  const porEmpresa = new Map<string, number>();
  alvos.forEach(l => {
    const chave = `${l.companyId} — ${l.empresa}`;
    porEmpresa.set(chave, (porEmpresa.get(chave) || 0) + 1);
  });

  console.log(
    `${alvos.length} atendimento(s) FECHADOS ocupando a coluna Suporte:`
  );
  [...porEmpresa.entries()]
    .sort((a, b) => b[1] - a[1])
    .forEach(([empresa, quantos]) => console.log(`  ${empresa}: ${quantos}`));

  if (simular) {
    console.log("\n--simular: nada foi apagado.");
    process.exit(0);
  }

  if (alvos.length === 0) {
    console.log("Nada a fazer.");
    process.exit(0);
  }

  /*
   * Apaga pelos ids JÁ APURADOS, e não repetindo a condição no DELETE: entre a
   * leitura e a escrita um atendimento pode ser reaberto, e o `status =
   * 'closed'` deixaria de valer para ele. Apagando pela lista, o que se remove
   * é exatamente o que foi contado e impresso acima.
   */
  const ids = alvos.map(l => Number(l.ticketId));

  const [, meta]: any = await sequelize.query(
    `DELETE FROM "TicketTags"
      WHERE "ticketId" IN (:ids)
        AND "tagId" IN (SELECT "id" FROM "Tags"
                         WHERE lower(btrim("name")) = :nomeDaEtiqueta)`,
    {
      replacements: { ids, nomeDaEtiqueta: NOME_DA_ETIQUETA_DE_SUPORTE }
    }
  );

  logger.info(
    `[suporte] coluna limpa: ${meta?.rowCount ?? ids.length} card(s) fechados removidos`
  );
  console.log(`\nRemovidos: ${meta?.rowCount ?? ids.length}`);

  // Sem isto o pool do Sequelize segura o processo, e o Node não descarrega o
  // buffer do stdout quando a saída é um pipe: o script parece travado com o
  // trabalho já feito.
  process.exit(0);
})().catch(err => {
  console.error(err);
  process.exit(1);
});
