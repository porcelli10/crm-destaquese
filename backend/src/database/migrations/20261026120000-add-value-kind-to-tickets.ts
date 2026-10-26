import { QueryInterface, DataTypes } from "sequelize";

/**
 * Tipo do valor do negócio (2026-10-26): `monthly` (mensalidade) ou
 * `one_time` (pagamento único). Pedido do Fábio para o fechamento da própria
 * Destaque-se: o Financeiro separa o que entra na base recorrente do que é
 * contrato pago de uma vez, e o card só tinha o número.
 *
 * É uma CONFIGURAÇÃO por empresa (`Settings.salesValueKind`): a maioria das
 * lojas vende serviço avulso e não tem o que escolher — a pergunta só aparece
 * onde foi ligada. Por isso a coluna nasce nula em toda parte: nulo é "não
 * informado", que é diferente de "único".
 *
 * Vai também no histórico de lançamentos, pelo mesmo motivo do `valueDate`:
 * corrigir o tipo amanhã não pode reescrever o que foi lançado hoje.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Tickets", "valueKind", {
      type: DataTypes.STRING(16),
      allowNull: true
    });
    await queryInterface.addColumn("TicketValueHistories", "valueKind", {
      type: DataTypes.STRING(16),
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("TicketValueHistories", "valueKind");
    await queryInterface.removeColumn("Tickets", "valueKind");
  }
};
