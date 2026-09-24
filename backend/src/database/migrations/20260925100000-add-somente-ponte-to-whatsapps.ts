import { QueryInterface, DataTypes } from "sequelize";

/**
 * Conexão que é SÓ PONTE (2026-09-25): o SaaS de agentes (FixAI) usa o nosso
 * app da Meta, cuja callback URL é daqui e não pode mudar. Para essas conexões
 * o CRM apenas repassa o evento cru da Meta à integração e não grava nada —
 * nem contato, nem ticket, nem mensagem, nem histórico. O cliente do SaaS não
 * é cliente do CRM e a conversa dele não pode aparecer aqui.
 *
 * Padrão `false`: nenhuma conexão existente muda de comportamento.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Whatsapps", "somentePonte", {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    });
  },
  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Whatsapps", "somentePonte");
  }
};
