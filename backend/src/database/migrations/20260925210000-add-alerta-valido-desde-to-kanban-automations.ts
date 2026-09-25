import { QueryInterface, DataTypes } from "sequelize";

/**
 * Desde quando a regra de "tempo na coluna" vale (2026-09-25).
 *
 * É o que impede o passivo de alertar. Medido no dia: a mediana de tempo na
 * coluna é de **267 horas (11 dias)** e **13.953 dos 15.090 cards (92%)** estão
 * lá há mais de 24h — ligar "alertar com 2h" sem esta data dispararia centenas
 * de popups de uma vez, por uma regra recém-criada. Ver
 * `KanbanAutomationServices/prazoDaColuna.janelaDoAlerta`.
 *
 * **Coluna, e não uma chave dentro de `settings`.** O builder grava o
 * `settings` INTEIRO a cada Salvar, então um carimbo guardado ali seria apagado
 * na próxima edição — a mesma razão pela qual a execução recorrente não guarda
 * "já rodou hoje".
 *
 * **O backfill é `now()`, não nulo.** As 106 automações existentes passam a
 * valer a partir de agora; nenhuma delas alerta nada do que já está parado.
 * Nulo é lido como "use o `updatedAt` da automação", que sempre existe — não há
 * caso especial a tratar.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("KanbanAutomations", "alertaValidoDesde", {
      type: DataTypes.DATE,
      allowNull: true,
      defaultValue: null
    });

    await queryInterface.sequelize.query(
      `UPDATE "KanbanAutomations" SET "alertaValidoDesde" = NOW()`
    );
  },
  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("KanbanAutomations", "alertaValidoDesde");
  }
};
