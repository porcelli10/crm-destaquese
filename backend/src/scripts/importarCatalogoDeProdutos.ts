/*
 * Importa um catálogo de produtos para uma empresa, a partir de um JSON.
 *
 *   node dist/scripts/importarCatalogoDeProdutos.js <arquivo.json> <companyId> [--saldo=N] [--simular]
 *
 * O JSON é uma lista de `{ codigo, descricao, preco, categoria }` — o formato
 * que sai da extração de uma "Listagem de Produtos" em PDF.
 *
 * ## Por que um script, e não SQL
 *
 * `Products.stock` só muda por `MoveStockService` (ver o CLAUDE.md). Um INSERT
 * que gravasse saldo direto deixaria o razão sem a linha que explica aquele
 * saldo, e o extrato passaria a mentir já no primeiro dia de uso. Aqui o
 * produto nasce com saldo zero e o saldo inicial entra como MOVIMENTO de
 * entrada, com motivo — exatamente o que uma contagem faria à mão.
 *
 * ## Rodar de novo é seguro
 *
 * O `sku` tem índice único parcial por empresa. Produto cujo código já existe
 * é PULADO, não atualizado: reimportar não duplica nem sobrescreve preço que
 * alguém corrigiu na tela depois. Quem quiser atualizar preço em massa faz
 * isso de propósito, não como efeito colateral de repetir uma importação.
 */
import "../bootstrap";
import fs from "fs";
import path from "path";
import sequelize from "../database";
import Product from "../models/Product";
import { createProduct } from "../services/StockServices/ProductServices";
import MoveStockService from "../services/StockServices/MoveStockService";
import { logger } from "../utils/logger";

interface ItemDoCatalogo {
  codigo?: string;
  descricao: string;
  preco?: number;
  categoria?: string;
}

const argumentos = process.argv.slice(2);
const arquivo = argumentos[0];
const companyId = Number(argumentos[1]);
const saldoInicial = Number(
  (argumentos.find(a => a.startsWith("--saldo=")) || "--saldo=0").split("=")[1]
);
const simular = argumentos.includes("--simular");

const EAN13 = /^\d{13}$/;

/** Dígito verificador do EAN-13 — é ele que prova que o código está inteiro. */
const eanValido = (codigo: string): boolean => {
  if (!EAN13.test(codigo)) return false;
  let soma = 0;
  for (let i = 0; i < 12; i += 1) soma += Number(codigo[i]) * (i % 2 ? 3 : 1);
  return (10 - (soma % 10)) % 10 === Number(codigo[12]);
};

/*
 * O código entra COMO VEIO, mesmo quando tem mais de 13 dígitos.
 *
 * Houve a tentação de truncar os 5 (de 4.670) que passam de 13, já que os 13
 * primeiros formam um EAN-13 válido. A simulação provou que isso PERDE
 * PRODUTO: o código truncado colide com outro item que existe de verdade na
 * lista — `2076625919551` é o "ALTO FALANTE A11", e truncar o "ALTO FALANTE
 * G22" para o mesmo número faria o segundo ser pulado como repetido. Quatro
 * produtos sumiriam em silêncio.
 *
 * Um sku esquisito é visível e se conserta na tela em dois cliques; um
 * produto que nunca chegou não deixa rastro nenhum.
 */
const normalizarCodigo = (codigo: string): string => (codigo || "").trim();

const executar = async (): Promise<void> => {
  if (!arquivo || !companyId) {
    console.error(
      "uso: node dist/scripts/importarCatalogoDeProdutos.js <arquivo.json> <companyId> [--saldo=N] [--simular]"
    );
    process.exit(1);
  }

  const itens: ItemDoCatalogo[] = JSON.parse(
    fs.readFileSync(path.resolve(arquivo), "utf8")
  );

  console.log(
    `Importando ${itens.length} itens para a empresa ${companyId}` +
      (saldoInicial ? ` com saldo inicial ${saldoInicial}` : " sem saldo") +
      (simular ? " [SIMULAÇÃO — nada será gravado]" : "")
  );

  const jaExistem = new Set(
    (
      await Product.findAll({
        where: { companyId },
        attributes: ["sku"]
      })
    )
      .map(p => p.sku)
      .filter(Boolean) as string[]
  );

  let criados = 0;
  let pulados = 0;
  let comSaldo = 0;
  const falhas: { item: ItemDoCatalogo; erro: string }[] = [];
  /** Código fora do padrão: entra assim mesmo, mas alguém precisa olhar. */
  const paraConferir: string[] = [];

  for (const item of itens) {
    const codigo = normalizarCodigo(item.codigo || "");
    if (/^\d{14,}$/.test(codigo)) {
      paraConferir.push(`${codigo}  ${item.descricao}`);
    }

    const nome = (item.descricao || "").trim();
    if (!nome) {
      falhas.push({ item, erro: "sem descrição" });
      continue;
    }

    if (codigo && jaExistem.has(codigo)) {
      pulados += 1;
      continue;
    }

    if (simular) {
      criados += 1;
      if (codigo) jaExistem.add(codigo);
      continue;
    }

    try {
      const produto = await createProduct(
        {
          name: nome,
          sku: codigo || null,
          // O código de barras só é preenchido quando é REALMENTE um EAN-13
          // válido; nos códigos internos de 6 dígitos ele fica vazio, porque
          // um leitor de código de barras não encontraria nada com aquilo.
          barcode: eanValido(codigo) ? codigo : null,
          category: item.categoria || null,
          salePrice: Number(item.preco) || 0,
          unit: "UN",
          type: "peca"
        },
        companyId
      );
      criados += 1;
      if (codigo) jaExistem.add(codigo);

      if (saldoInicial > 0) {
        const r = await MoveStockService({
          companyId,
          productId: produto.id,
          type: "entrada",
          quantity: saldoInicial,
          reason: "Importação do catálogo"
        });
        if (r.ok) comSaldo += 1;
      }
    } catch (err: any) {
      falhas.push({ item, erro: err?.message || String(err) });
    }
  }

  console.log("");
  console.log(`criados .......... ${criados}`);
  console.log(`pulados (já tinha) ${pulados}`);
  console.log(`com saldo ........ ${comSaldo}`);
  console.log(`falhas ........... ${falhas.length}`);
  if (paraConferir.length) {
    console.log(`\ncódigo com mais de 13 dígitos (importado como veio, confira na tela): ${paraConferir.length}`);
    paraConferir.forEach(t => console.log(`   ${t}`));
  }
  falhas.slice(0, 20).forEach(f =>
    console.log(`   FALHA ${f.item.codigo} ${f.item.descricao}: ${f.erro}`)
  );

  await sequelize.close();
};

executar().catch(err => {
  logger.error(err);
  process.exit(1);
});
