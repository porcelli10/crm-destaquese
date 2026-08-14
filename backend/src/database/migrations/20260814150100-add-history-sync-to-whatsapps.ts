import { QueryInterface, DataTypes } from "sequelize";

/**
 * Estado da sincronização de histórico da Coexistência, por conexão.
 *
 * A Meta aceita o pedido UMA VEZ por onboarding, e a resposta do
 * `POST /{phone-number-id}/smb_app_data` **não diz** se o cliente aprovou o
 * compartilhamento na tela do Embedded Signup — ela só confirma que o pedido
 * foi aceito. Quem responde isso é o webhook que chega depois (ou o erro
 * `2593109`, que significa recusa).
 *
 * Sem registrar isso, ninguém consegue responder "por que o cliente X não tem
 * histórico?" — e a resposta tem três causas possíveis (não pedimos, ele
 * recusou, ou a janela de 24h fechou) que a tela precisa distinguir.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Whatsapps", "historySyncStatus", {
      type: DataTypes.STRING,
      allowNull: true
    });
    await queryInterface.addColumn("Whatsapps", "historySyncRequestedAt", {
      type: DataTypes.DATE,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Whatsapps", "historySyncStatus");
    await queryInterface.removeColumn("Whatsapps", "historySyncRequestedAt");
  }
};
