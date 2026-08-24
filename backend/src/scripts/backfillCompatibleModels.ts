/*
 * Preenche `Products.compatibleModels` a partir do nome, para o catálogo que
 * já existe (o cadastro novo preenche sozinho via `ProductServices`).
 *
 *   node dist/scripts/backfillCompatibleModels.js <companyId|todas> [--simular] [--refazer]
 *
 * - Padrão: só toca produto com `compatibleModels` NULO — rodar de novo é
 *   seguro e não desfaz correção feita à mão no painel.
 * - `--refazer`: re-extrai TUDO da empresa (usar depois de melhorar o
 *   extrator; sobrescreve ajuste manual — avisar antes).
 * - `--simular`: conta e lista sem gravar nada.
 *
 * Extração com confiança BAIXA grava nulo e o item sai no relatório final —
 * essa lista é o que um humano revisa no painel. Lista errada seria pior que
 * lista nenhuma: o agente negaria peça que está na prateleira.
 */
import "../bootstrap";
import sequelize from "../database";
import Product from "../models/Product";
import { extrairModelos } from "../services/StockServices/extrairModelos";
import { logger } from "../utils/logger";

const argumentos = process.argv.slice(2);
const alvo = argumentos[0];
const simular = argumentos.includes("--simular");
const refazer = argumentos.includes("--refazer");

const rodar = async (): Promise<void> => {
  if (!alvo) {
    // eslint-disable-next-line no-console
    console.log(
      "Uso: node dist/scripts/backfillCompatibleModels.js <companyId|todas> [--simular] [--refazer]"
    );
    process.exit(1);
  }

  const where: any = {};
  if (alvo !== "todas") where.companyId = Number(alvo);
  if (!refazer) where.compatibleModels = null;

  const produtos = await Product.findAll({ where, order: [["id", "ASC"]] });

  let preenchidos = 0;
  let genericos = 0;
  const paraRevisao: { id: number; name: string }[] = [];

  for (const produto of produtos) {
    const extracao = extrairModelos(produto.name);

    if (extracao.confianca === "baixa") {
      paraRevisao.push({ id: produto.id, name: produto.name });
      // `--refazer` num item que tinha lista: volta a nulo, para a revisão
      // enxergá-lo — manter a lista velha esconderia o problema novo.
      if (!simular && refazer && produto.compatibleModels !== null) {
        await produto.update({ compatibleModels: null });
      }
      continue;
    }

    if (!extracao.modelos.length) genericos += 1;
    else preenchidos += 1;

    if (!simular) {
      await produto.update({ compatibleModels: extracao.modelos });
    }
  }

  logger.info(
    `[backfill:modelos] alvo=${alvo}: ${produtos.length} produtos lidos, ` +
      `${preenchidos} com modelos, ${genericos} genéricos ([]), ` +
      `${paraRevisao.length} para revisão${simular ? " [SIMULAÇÃO]" : ""}`
  );

  if (paraRevisao.length) {
    // eslint-disable-next-line no-console
    console.log("\nPara revisão humana (confiança baixa):");
    // eslint-disable-next-line no-console
    paraRevisao.forEach(p => console.log(`  #${p.id}  ${p.name}`));
  }

  await sequelize.close();
};

rodar().catch(err => {
  logger.error(`[backfill:modelos] falhou: ${err?.message || err}`);
  process.exit(1);
});
