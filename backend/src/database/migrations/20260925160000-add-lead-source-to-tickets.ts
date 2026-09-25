import { QueryInterface, DataTypes } from "sequelize";

/**
 * De onde o lead veio, dito à mão (2026-09-25): "instagram", "facebook",
 * "whatsapp", "indicacao", "prospeccao", "google", "site" ou "outro".
 *
 * NULO = ninguém disse, e a tela mostra o que consegue inferir (referral da
 * Meta, regra da landing page ou a conexão da conversa). Preenchido, vence a
 * inferência: é alguém corrigindo o que o sistema não tinha como saber —
 * tipicamente o card criado pela API, que herda a conexão do token e nasce
 * "Instagram" sem nunca ter tido uma mensagem.
 *
 * A lista mora em `helpers/origemDoLeadManual.ts`. STRING e não ENUM pela
 * mesma razão do `saleChannel`: ALTER TYPE em migration que o entrypoint
 * engole é bug silencioso.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Tickets", "leadSource", {
      type: DataTypes.STRING(20),
      allowNull: true
    });
  },
  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Tickets", "leadSource");
  }
};
