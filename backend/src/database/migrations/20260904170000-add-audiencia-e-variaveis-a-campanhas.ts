import { QueryInterface, DataTypes } from "sequelize";

// O disparo em massa por template passa a escolher o público na BASE REAL.
//
// Medido em 2026-09-04, na produção: as listas de campanha (`ContactLists`)
// tinham **1 contato** em toda a base — um chamado "teste" —, contra **139.643
// contatos reais** em `Contacts`. Ninguém mantém a lista paralela, e por isso
// não havia uma única campanha na base inteira: o motor existia e não tinha
// com quem falar.
//
// `audienceSource` fica em `list` para não mexer no comportamento de quem já
// tivesse uma campanha montada — não há nenhuma, mas o padrão barato é o que
// não muda nada.
//
// `templateVariables` é o segundo buraco: o disparo mandava `templateName` e
// NENHUM parâmetro, e a Meta recusa template com variável sem parâmetro
// (132000). Dos 47 templates aprovados, 15 têm `{{n}}` — justamente os de
// marketing, que trazem o nome do cliente.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Campaigns", "audienceSource", {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: "list"
    });

    // TEXT e não JSONB: o filtro é lido inteiro e nunca consultado por dentro,
    // e é o mesmo formato que `KanbanAutomations.actions` e
    // `ServiceOrders.checklist` já usam neste banco.
    await queryInterface.addColumn("Campaigns", "audienceFilters", {
      type: DataTypes.TEXT,
      allowNull: true
    });

    await queryInterface.addColumn("CampaignChannels", "templateVariables", {
      type: DataTypes.TEXT,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("CampaignChannels", "templateVariables");
    await queryInterface.removeColumn("Campaigns", "audienceFilters");
    await queryInterface.removeColumn("Campaigns", "audienceSource");
  }
};
