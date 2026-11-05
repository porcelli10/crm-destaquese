import { QueryInterface, DataTypes } from "sequelize";

/**
 * As NFS-e emitidas (Fase 3, 2026-11-05). Uma linha por TENTATIVA: a DPS
 * rejeitada fica registrada com o motivo, e a próxima tentativa nasce noutra
 * linha, com outro número.
 *
 * ## As duas travas são do banco
 *
 * - `(companyId, ambiente, serie, numeroDps)` único: duas notas nunca saem
 *   com o mesmo número, mesmo que a reserva falhasse.
 * - Uma O.S. tem no máximo UMA nota `processando` ou `autorizada` por
 *   ambiente (índice parcial). É o que impede o duplo clique, e dois
 *   atendentes ao mesmo tempo, de emitirem duas notas para o mesmo conserto.
 *
 * `serviceOrderId` é SET NULL: apagar a O.S. não apaga a nota fiscal — ela
 * existe no portal de qualquer jeito, e o XML tem de ser guardado por 5 anos.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("ServiceInvoices", {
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
      serviceOrderId: {
        type: DataTypes.INTEGER,
        references: { model: "ServiceOrders", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      userId: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      ambiente: { type: DataTypes.STRING, allowNull: false },
      serie: { type: DataTypes.STRING, allowNull: false },
      numeroDps: { type: DataTypes.BIGINT, allowNull: false },
      idDps: { type: DataTypes.STRING, allowNull: false },
      /** processando | autorizada | rejeitada */
      status: { type: DataTypes.STRING, allowNull: false },
      chaveAcesso: { type: DataTypes.STRING, allowNull: true },
      numeroNfse: { type: DataTypes.STRING, allowNull: true },
      valorServico: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
      tomadorNome: { type: DataTypes.STRING, allowNull: true },
      tomadorDocumento: { type: DataTypes.STRING, allowNull: true },
      motivo: { type: DataTypes.TEXT, allowNull: true },
      dpsXml: { type: DataTypes.TEXT, allowNull: false },
      nfseXml: { type: DataTypes.TEXT, allowNull: true },
      autorizadaEm: { type: DataTypes.DATE, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addIndex("ServiceInvoices", ["companyId", "ambiente", "serie", "numeroDps"], {
      unique: true,
      name: "service_invoices_numero_unico"
    });
    await queryInterface.sequelize.query(
      `CREATE UNIQUE INDEX service_invoices_uma_por_os
         ON "ServiceInvoices" ("serviceOrderId", ambiente)
      WHERE status IN ('processando', 'autorizada') AND "serviceOrderId" IS NOT NULL`
    );
    await queryInterface.addIndex("ServiceInvoices", ["companyId", "createdAt"], {
      name: "service_invoices_empresa_data"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("ServiceInvoices");
  }
};
