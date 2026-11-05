import { QueryInterface, DataTypes } from "sequelize";

/**
 * Data de nascimento do cliente na O.S. (2026-11-06).
 *
 * DATEONLY, como `Contacts.birthDate`: aniversário é um dia civil, e um
 * timestamp viraria o dia anterior no fuso do Brasil. A O.S. guarda o que foi
 * digitado no balcão; o contato vinculado recebe a data se ainda não tiver
 * (`guardarTomadorNoContato`) — é pelo contato que a felicitação e o aviso de
 * aniversariantes alcançam o cliente.
 *
 * O índice é por (empresa, mês, dia), parcial, para a consulta do aviso do dia
 * não varrer todas as O.S.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("ServiceOrders", "customerBirthDate", {
      type: DataTypes.DATEONLY,
      allowNull: true
    });
    await queryInterface.sequelize.query(`
      CREATE INDEX IF NOT EXISTS service_orders_birthday_day_month
        ON "ServiceOrders" (
          "companyId",
          EXTRACT(MONTH FROM "customerBirthDate"),
          EXTRACT(DAY FROM "customerBirthDate")
        )
        WHERE "customerBirthDate" IS NOT NULL;
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `DROP INDEX IF EXISTS service_orders_birthday_day_month;`
    );
    await queryInterface.removeColumn("ServiceOrders", "customerBirthDate");
  }
};
