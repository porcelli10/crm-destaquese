/**
 * Instala o modelo "Reagendamento" nas empresas que já existem (2026-11-18).
 *
 *   node dist/scripts/instalarFunilDeReagendamento.js --todas [--simular] [--pular=9,43]
 *   node dist/scripts/instalarFunilDeReagendamento.js 5 7 12 [--simular]
 *
 * Em cada empresa: os 3 templates na WABA de cada conexão oficial, o funil
 * "Reagendamento" e a automação na coluna "Não compareceu" — desativando a
 * automação antiga do template follow_nao_compareceu*. Tudo idempotente: rodar
 * de novo só faz o que falta. Empresas em SÉRIE (são chamadas à Meta).
 */
import "../bootstrap";
import "../database";
import { Op } from "sequelize";

import Company from "../models/Company";
import Instalar from "../services/MessageFunnelServices/InstalarFunilDeReagendamentoService";

const main = async () => {
  const args = process.argv.slice(2);
  const simular = args.includes("--simular");
  const pular = new Set(
    (args.find(a => a.startsWith("--pular=")) || "--pular=")
      .slice("--pular=".length)
      .split(",")
      .filter(Boolean)
      .map(Number)
  );

  let ids = args.filter(a => /^\d+$/.test(a)).map(Number);
  if (args.includes("--todas")) {
    const empresas = await Company.findAll({
      where: { status: { [Op.ne]: false } },
      attributes: ["id"],
      order: [["id", "ASC"]]
    });
    ids = empresas.map(e => e.id);
  }
  ids = ids.filter(id => !pular.has(id));

  if (!ids.length) {
    console.log("Informe ids de empresa ou --todas.");
    process.exit(1);
  }

  console.log(`${simular ? "SIMULANDO" : "INSTALANDO"} em ${ids.length} empresas`);

  for (const id of ids) {
    // eslint-disable-next-line no-await-in-loop
    const r = await Instalar(id, { simular });
    console.log(
      JSON.stringify({
        empresa: id,
        templates: r.templates.map(t => ({
          conexao: t.whatsappId,
          criados: t.criados,
          jaExistiam: t.jaExistiam.length,
          falhas: t.falhas
        })),
        funil: r.funilId,
        funilCriado: r.funilCriado,
        automacoesCriadas: r.automacoesCriadas,
        desativadas: r.automacoesDesativadas,
        erros: r.erros
      })
    );
  }

  process.exit(0);
};

main().catch(err => {
  console.error(err);
  process.exit(1);
});
