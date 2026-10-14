import { QueryInterface, DataTypes } from "sequelize";

/*
 * Cada clique da landing, guardado (14/10/2026).
 *
 * Até aqui o clique vivia só no Redis, por 30 dias, e o comentário de
 * `cliquesDeOrigem` já dizia o preço: "não dá para medir quantos cliques viraram
 * conversa". Medido na IBTECH: 359 de 612 atendimentos novos em 30 dias sem
 * origem nenhuma, e o Google reportando bem mais do que o CRM contava — sem esta
 * tabela não há como separar "o lead apagou o código" de "nem chegou a enviar".
 *
 * `ticketId` nulo = o clique ainda não virou conversa (ou nunca vai). Quando a
 * mensagem chega com o código, ele é preenchido. Apagar o atendimento não apaga
 * o clique (SET NULL): é o dado que mede o funil.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("LeadClicks", {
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
      // O código curto que vai no texto do wa.me.
      code: { type: DataTypes.STRING(32), allowNull: false },
      gclid: { type: DataTypes.TEXT, allowNull: true },
      wbraid: { type: DataTypes.TEXT, allowNull: true },
      gbraid: { type: DataTypes.TEXT, allowNull: true },
      fbclid: { type: DataTypes.TEXT, allowNull: true },
      utmSource: { type: DataTypes.STRING, allowNull: true },
      utmMedium: { type: DataTypes.STRING, allowNull: true },
      utmCampaign: { type: DataTypes.TEXT, allowNull: true },
      utmContent: { type: DataTypes.TEXT, allowNull: true },
      utmTerm: { type: DataTypes.TEXT, allowNull: true },
      page: { type: DataTypes.TEXT, allowNull: true },
      ticketId: {
        type: DataTypes.INTEGER,
        references: { model: "Tickets", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      matchedAt: { type: DataTypes.DATE, allowNull: true },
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

    // O mesmo código registrado duas vezes (beacon + fetch) vale uma: a primeira.
    await queryInterface.addIndex("LeadClicks", ["companyId", "code"], {
      unique: true,
      name: "lead_clicks_company_code_unique"
    });
    await queryInterface.addIndex("LeadClicks", ["companyId", "createdAt"], {
      name: "lead_clicks_company_created"
    });
    await queryInterface.addIndex("LeadClicks", ["ticketId"], {
      name: "lead_clicks_ticket"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("LeadClicks");
  }
};
