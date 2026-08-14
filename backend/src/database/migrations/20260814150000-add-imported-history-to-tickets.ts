import { QueryInterface, DataTypes } from "sequelize";

/**
 * Marca o atendimento que nasceu de uma IMPORTAÇÃO de histórico do WhatsApp
 * (Coexistência), e não de uma conversa que aconteceu no CRM.
 *
 * Sem esta coluna a importação envenena os números da operação de duas
 * maneiras, e nenhuma delas dá erro:
 *
 * 1. Os tickets são criados HOJE. Relatórios e Dashboard cortam o período por
 *    `Tickets.createdAt`, então centenas de conversas antigas apareceriam como
 *    "atendimentos de hoje".
 * 2. Eles não têm atendente. Como "IA" na tela quer dizer `userId IS NULL`,
 *    todos seriam contados como atendidos pelo agente — corrompendo justamente
 *    a métrica pela qual esta operação se mede.
 *
 * É também o que permite desfazer uma importação inteira sem tocar em nada
 * real.
 */
module.exports = {
  up: (queryInterface: QueryInterface) =>
    queryInterface.addColumn("Tickets", "importedHistory", {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    }),

  down: (queryInterface: QueryInterface) =>
    queryInterface.removeColumn("Tickets", "importedHistory")
};
