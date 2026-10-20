import { QueryInterface, DataTypes } from "sequelize";

/**
 * O agente abre a O.S. no GestãoClick (2026-10-20, pedido para a Rei do
 * Celular).
 *
 * - `abrirOs` nasce DESLIGADO: abrir O.S. escreve no sistema da loja, e um
 *   deploy não pode passar a criar ordens em nenhuma empresa sem ela pedir.
 * - `osSituacaoInicialId` é a situação em que a O.S. nasce. Não há padrão: a
 *   Rei do Celular tem TRÊS situações chamadas "Em aberto", e escolher uma por
 *   palpite poria a O.S. numa coluna que a loja não olha.
 * - `osVendedorId` é opcional: o funcionário que aparece como vendedor.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("GestaoClickIntegrations", "abrirOs", {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    });
    await queryInterface.addColumn("GestaoClickIntegrations", "osSituacaoInicialId", {
      type: DataTypes.STRING,
      allowNull: true
    });
    await queryInterface.addColumn("GestaoClickIntegrations", "osVendedorId", {
      type: DataTypes.STRING,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("GestaoClickIntegrations", "osVendedorId");
    await queryInterface.removeColumn("GestaoClickIntegrations", "osSituacaoInicialId");
    await queryInterface.removeColumn("GestaoClickIntegrations", "abrirOs");
  }
};
