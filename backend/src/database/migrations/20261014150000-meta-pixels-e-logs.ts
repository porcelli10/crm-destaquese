import { QueryInterface, DataTypes } from "sequelize";

/*
 * Vários destinos de conversão por empresa + registro de cada evento enviado
 * à Meta (14/10/2026).
 *
 * - `MetaConversionConfigs.name`: nome do destino ("Conversão venda"). A trava
 *   de um destino por empresa SAI: com a ação "Disparar conversão" da
 *   automação, a empresa escolhe para QUAIS dos seus pixels cada evento vai.
 *   O envio automático de Purchase/LeadSubmitted continua usando o primeiro
 *   destino ativo (menor id), como sempre fez.
 * - `MetaConversionLogs`: uma linha por tentativa — o que foi, para onde, e o
 *   motivo se falhou. Antes só existia `lastError` (a última falha) e o log do
 *   container, que some.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("MetaConversionConfigs", "name", {
      type: DataTypes.STRING,
      allowNull: true
    });

    await queryInterface.removeIndex(
      "MetaConversionConfigs",
      "meta_conversion_configs_company_unique"
    );
    await queryInterface.addIndex("MetaConversionConfigs", ["companyId"], {
      name: "meta_conversion_configs_company_idx"
    });

    await queryInterface.createTable("MetaConversionLogs", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      // Apagar o atendimento ou o destino não pode apagar o registro de que o
      // evento foi enviado: é justamente quando alguém vai olhar.
      ticketId: {
        type: DataTypes.INTEGER,
        references: { model: "Tickets", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      configId: {
        type: DataTypes.INTEGER,
        references: { model: "MetaConversionConfigs", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      // Nome do destino e dataset COPIADOS: renomear ou apagar o destino
      // amanhã não reescreve o que o log já contou.
      configName: { type: DataTypes.STRING, allowNull: true },
      datasetId: { type: DataTypes.STRING, allowNull: true },
      eventName: { type: DataTypes.STRING, allowNull: false },
      eventId: { type: DataTypes.STRING, allowNull: true },
      value: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
      // "venda" | "agendamento" | "automacao" | "teste"
      origin: { type: DataTypes.STRING, allowNull: false },
      // "enviado" | "falhou"
      status: { type: DataTypes.STRING, allowNull: false },
      error: { type: DataTypes.TEXT, allowNull: true },
      automationId: { type: DataTypes.INTEGER, allowNull: true },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW
      }
    });

    await queryInterface.addIndex("MetaConversionLogs", ["companyId", "createdAt"], {
      name: "meta_conversion_logs_company_created"
    });
    // A trava de "já enviado" da ação pergunta por (ticket, evento, automação).
    await queryInterface.addIndex(
      "MetaConversionLogs",
      ["ticketId", "eventName", "automationId"],
      { name: "meta_conversion_logs_ticket_event" }
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("MetaConversionLogs");
    await queryInterface.removeIndex(
      "MetaConversionConfigs",
      "meta_conversion_configs_company_idx"
    );
    // Só recria o índice único se não houver duplicata — senão o down falharia.
    await queryInterface.sequelize.query(`
      DELETE FROM "MetaConversionConfigs" a USING "MetaConversionConfigs" b
      WHERE a."companyId" = b."companyId" AND a.id > b.id
    `);
    await queryInterface.addIndex("MetaConversionConfigs", ["companyId"], {
      unique: true,
      name: "meta_conversion_configs_company_unique"
    });
    await queryInterface.removeColumn("MetaConversionConfigs", "name");
  }
};
