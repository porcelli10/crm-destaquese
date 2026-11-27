import { QueryInterface, DataTypes } from "sequelize";

/*
 * Comunicados do sistema (2026-11-27, pedido do Fabio): novidade do CRM que o
 * cliente precisa entender aparece numa janela logo ao abrir o painel.
 *
 * Reaproveita a tabela "Announcements" (os "Informativos" herdados do
 * atendechat, vazia em produção) e acrescenta:
 *
 * - `approvalStatus`: pendente | aprovado | recusado | arquivado. Todo
 *   comunicado nasce PENDENTE na Empresa 1 e só chega aos clientes quando
 *   alguém de lá aprova. `status` (boolean antigo) passa a espelhar
 *   "aprovado", para o sininho continuar lendo a mesma coisa.
 * - `ctaLabel` / `ctaUrl`: o botão da janela ("Ver como funciona").
 * - `companyIds`: JSON com as empresas que recebem; nulo = todas.
 * - `onlyAdmins`: só usuários admin veem (novidade de configuração).
 * - `publishedAt` / `approvedById` / `approvedByName`: quem liberou e quando.
 *
 * `AnnouncementViews`: uma linha por usuário que já viu (ou clicou no botão).
 * É o que impede a janela de voltar e o que mostra à Empresa 1 o alcance.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Announcements", "approvalStatus", {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: "pendente"
    });
    await queryInterface.addColumn("Announcements", "ctaLabel", {
      type: DataTypes.STRING,
      allowNull: true
    });
    await queryInterface.addColumn("Announcements", "ctaUrl", {
      type: DataTypes.TEXT,
      allowNull: true
    });
    await queryInterface.addColumn("Announcements", "companyIds", {
      type: DataTypes.TEXT,
      allowNull: true
    });
    await queryInterface.addColumn("Announcements", "onlyAdmins", {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    });
    await queryInterface.addColumn("Announcements", "publishedAt", {
      type: DataTypes.DATE,
      allowNull: true
    });
    await queryInterface.addColumn("Announcements", "approvedById", {
      type: DataTypes.INTEGER,
      allowNull: true
    });
    await queryInterface.addColumn("Announcements", "approvedByName", {
      type: DataTypes.STRING,
      allowNull: true
    });

    // Os antigos ativos (se houver) contam como aprovados.
    await queryInterface.sequelize.query(
      `UPDATE "Announcements" SET "approvalStatus" = 'aprovado',
         "publishedAt" = COALESCE("publishedAt", "createdAt")
       WHERE status = true`
    );

    await queryInterface.createTable("AnnouncementViews", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      announcementId: {
        type: DataTypes.INTEGER,
        references: { model: "Announcements", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      userId: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      clickedCta: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addIndex("AnnouncementViews", ["announcementId", "userId"], {
      unique: true,
      name: "announcement_views_unique"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("AnnouncementViews");
    for (const col of [
      "approvalStatus",
      "ctaLabel",
      "ctaUrl",
      "companyIds",
      "onlyAdmins",
      "publishedAt",
      "approvedById",
      "approvedByName"
    ]) {
      await queryInterface.removeColumn("Announcements", col);
    }
  }
};
