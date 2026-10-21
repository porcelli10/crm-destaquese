import { QueryInterface, DataTypes } from "sequelize";
import { paginaDoClique } from "../../helpers/paginaDoClique";

// A PÁGINA do site de onde veio o clique (ex.: ibtechmanaus.com/iphones).
//
// Pedido da IBTECH em 2026-10-21: separar os leads por página da landing
// (/campanha, /iphones, /notebook). O clique registrado já guardava a URL em
// `LeadClicks.page` desde 14/10, mas a origem do atendimento não — e o
// relatório lê a origem.
//
// Fotografia, como as colunas vizinhas. Nula em toda origem reconhecida só
// pela frase do wa.me: a frase não diz de qual página o lead veio.
//
// O backfill casa pelo marcador `[g<código>]`, que é exatamente o que liga a
// origem ao clique, e normaliza a URL pelo mesmo helper do código novo — uma
// segunda normalização em SQL divergiria no primeiro caso estranho.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("TicketOrigins", "pagina", {
      type: DataTypes.TEXT,
      allowNull: true
    });

    const [linhas]: any = await queryInterface.sequelize.query(`
      SELECT o."id", c."page"
        FROM "TicketOrigins" o
        JOIN "LeadClicks" c
          ON c."companyId" = o."companyId"
         AND o."marcador" = '[g' || c."code" || ']'
       WHERE c."page" IS NOT NULL
    `);

    for (const l of linhas || []) {
      const pagina = paginaDoClique(l.page);
      if (!pagina) continue;
      await queryInterface.sequelize.query(
        `UPDATE "TicketOrigins" SET "pagina" = :pagina WHERE "id" = :id`,
        { replacements: { pagina, id: l.id } }
      );
    }
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("TicketOrigins", "pagina");
  }
};
