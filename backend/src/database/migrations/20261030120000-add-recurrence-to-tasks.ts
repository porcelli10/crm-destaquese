import { QueryInterface, DataTypes } from "sequelize";

/**
 * Tarefa recorrente (2026-10-30): "todo dia às 17h, lembrar de responder quem
 * está no Suporte".
 *
 * `recurrence` nulo = tarefa única, que é o que as tarefas existentes são —
 * nenhuma muda de comportamento. A regra está em `helpers/recorrenciaDaTarefa`.
 * JSONB e não ENUM: a forma muda com o tipo (dias da semana × dia do mês), e
 * acrescentar valor a enum do Postgres exige `ALTER TYPE`, que o entrypoint
 * engoliria se falhasse.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Tasks", "recurrence", {
      type: DataTypes.JSONB,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Tasks", "recurrence");
  }
};
