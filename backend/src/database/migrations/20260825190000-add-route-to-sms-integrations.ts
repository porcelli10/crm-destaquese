import { QueryInterface, DataTypes } from "sequelize";

/**
 * A rota de envio da Comtele, escolhida pelo cliente.
 *
 * `route` é **obrigatório** no corpo do `POST /messages/sms/send` da API nova,
 * e os valores são **da conta**: na conta de teste de 2026-08-25 eram
 * `16 Marketing (R$ 0,10)` e `17 Premium (R$ 0,12)`. O exemplo da
 * documentação usa `17` — cravá-lo escolheria o mais caro pelo cliente, e nem
 * existiria numa conta com outro cadastro. Provado: um POST sem rota válida
 * responde 400 com *"A rota informada não está cadastrada para o usuário"*.
 *
 * Por isso ela é listada por `GET /routes` e guardada aqui. Nula quer dizer
 * "ainda não escolhida" — e nesse estado o envio recusa com o motivo na tela,
 * em vez de adivinhar um número que custa dinheiro do cliente.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("SmsIntegrations", "routeId", {
      type: DataTypes.INTEGER,
      allowNull: true
    });
    await queryInterface.addColumn("SmsIntegrations", "routeName", {
      // O nome COPIADO no instante da escolha, para a tela dizer "Marketing"
      // sem consultar o provedor a cada abertura. Mesma razão de
      // `Tickets.closeReason` guardar o texto ao lado do vínculo.
      type: DataTypes.STRING,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("SmsIntegrations", "routeName");
    await queryInterface.removeColumn("SmsIntegrations", "routeId");
  }
};
