import "../bootstrap";
import "../database";

import { QueryTypes } from "sequelize";

import sequelize from "../database";
import { NOME_DA_ETIQUETA_DE_SUPORTE } from "../helpers/etiquetaDeSuporte";
import { logger } from "../utils/logger";

/**
 * Migra a coluna "Suporte" do Kanban para ETIQUETA (decisão do Fabio em
 * 2026-10-17): o suporte passa a existir só na aba Suporte da lista de
 * atendimentos; no quadro o card fica na etapa dele e mostra a etiqueta.
 *
 * Por empresa (ou todas), nesta ordem:
 *
 * 1. Tira a etiqueta Suporte dos atendimentos que NÃO estão `pending`. A aba
 *    Suporte é `pending` + etiqueta; `open` é alguém que já aceitou, `closed`
 *    já acabou — eram os cards "parados" na coluna (medido em 2026-10-17:
 *    1.907 open e 42 closed contra 649 pending).
 * 2. Vira a(s) tag(s) Suporte em etiqueta comum: `kanban = 0`, sem funil, sem
 *    posição. As automações penduradas nela continuam (o
 *    `EnviarParaSuporteService` dispara "ao entrar").
 *
 * O card `pending` que estava SÓ na coluna Suporte passa a aparecer em
 * "Em aberto" com a etiqueta — ele nunca teve etapa de funil.
 *
 * Uso:
 *   npx ts-node src/scripts/migrarSuporteParaEtiqueta.ts --simular        # só mede
 *   npx ts-node src/scripts/migrarSuporteParaEtiqueta.ts 39               # uma empresa
 *   npx ts-node src/scripts/migrarSuporteParaEtiqueta.ts 39,40,41
 *   npx ts-node src/scripts/migrarSuporteParaEtiqueta.ts --todas
 *
 * Reversível: `UPDATE "Tags" SET kanban=1 WHERE id IN (...)` devolve a coluna;
 * as etiquetas tiradas no passo 1 estão no log (ids) e no backup do banco.
 */

const simular = process.argv.includes("--simular");
const todas = process.argv.includes("--todas");
const empresas = process.argv
  .filter(a => /^\d+(,\d+)*$/.test(a))
  .flatMap(a => a.split(",").map(Number));

if (!simular && !todas && empresas.length === 0) {
  console.error("Informe as empresas (ex.: 39,40), --todas ou --simular.");
  process.exit(1);
}

const filtroEmpresa = empresas.length ? `AND t."companyId" IN (:empresas)` : "";
const filtroTag = empresas.length ? `AND tg."companyId" IN (:empresas)` : "";

(async () => {
  const repl = {
    nomeDaEtiqueta: NOME_DA_ETIQUETA_DE_SUPORTE,
    ...(empresas.length ? { empresas } : {})
  };

  const colunas: any[] = await sequelize.query(
    `SELECT tg."id", tg."companyId", c."name" AS empresa, tg."kanban", tg."pipelineId"
       FROM "Tags" tg
       JOIN "Companies" c ON c."id" = tg."companyId"
      WHERE lower(btrim(tg."name")) = :nomeDaEtiqueta
        AND tg."kanban" = 1
        ${filtroTag}
      ORDER BY tg."companyId", tg."id"`,
    { type: QueryTypes.SELECT, replacements: repl }
  );

  const paraTirar: any[] = await sequelize.query(
    `SELECT t."status", t."companyId", COUNT(*)::int AS quantos
       FROM "TicketTags" tt
       JOIN "Tags" tg ON tg."id" = tt."tagId"
                     AND lower(btrim(tg."name")) = :nomeDaEtiqueta
       JOIN "Tickets" t ON t."id" = tt."ticketId"
      WHERE t."status" <> 'pending'
        ${filtroEmpresa}
      GROUP BY 1, 2
      ORDER BY 2, 1`,
    { type: QueryTypes.SELECT, replacements: repl }
  );

  console.log(`${colunas.length} coluna(s) Suporte a virar etiqueta:`);
  colunas.forEach(c =>
    console.log(`  tag ${c.id} — empresa ${c.companyId} (${c.empresa}), funil ${c.pipelineId ?? "-"}`)
  );
  const totalTirar = paraTirar.reduce((n, l) => n + Number(l.quantos), 0);
  console.log(`\n${totalTirar} etiqueta(s) Suporte a tirar de atendimentos não pendentes:`);
  paraTirar.forEach(l =>
    console.log(`  empresa ${l.companyId}: ${l.quantos} ${l.status}`)
  );

  if (simular) {
    console.log("\n--simular: nada foi alterado.");
    process.exit(0);
  }

  const tx = await sequelize.transaction();
  try {
    const [, tiradas]: any = await sequelize.query(
      `DELETE FROM "TicketTags" tt
        USING "Tags" tg, "Tickets" t
       WHERE tg."id" = tt."tagId"
         AND lower(btrim(tg."name")) = :nomeDaEtiqueta
         AND t."id" = tt."ticketId"
         AND t."status" <> 'pending'
         ${filtroEmpresa}`,
      { replacements: repl, transaction: tx }
    );

    const ids = colunas.map(c => Number(c.id));
    let viradas = 0;
    if (ids.length) {
      const [, meta]: any = await sequelize.query(
        `UPDATE "Tags"
            SET "kanban" = 0, "pipelineId" = NULL, "position" = NULL
          WHERE "id" IN (:ids)`,
        { replacements: { ids }, transaction: tx }
      );
      viradas = meta?.rowCount ?? ids.length;
    }

    await tx.commit();

    logger.info(
      `[suporte] migração: ${tiradas?.rowCount ?? totalTirar} etiqueta(s) tiradas de não pendentes, ${viradas} coluna(s) viraram etiqueta (tags ${ids.join(",") || "-"})`
    );
    console.log(
      `\nFeito: ${tiradas?.rowCount ?? totalTirar} etiqueta(s) tiradas, ${viradas} coluna(s) → etiqueta.`
    );
    console.log("Peça F5 no Kanban de quem estiver com ele aberto (as colunas mudaram).");
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  process.exit(0);
})().catch(err => {
  console.error(err);
  process.exit(1);
});
