import { QueryInterface, DataTypes } from "sequelize";

/**
 * Números que pediram para não receber mais SMS.
 *
 * A Anatel exige saída em envio publicitário, e a LGPD dá ao titular o direito
 * de revogar o consentimento. Sem esta tabela conferida em TODO envio, o
 * descadastro seria uma promessa escrita no rodapé da mensagem e não cumprida
 * — que é pior do que não oferecer.
 *
 * ## Por que `companyId` é anulável
 *
 * Duas camadas, e as duas importam:
 *
 * - **Com `companyId`**: o titular pediu para sair da lista *daquela* empresa.
 *   É o descadastro normal, e é o que a lei descreve — sair de um remetente
 *   não é sair de todos.
 * - **Com `companyId` NULO**: bloqueio global, só da Destaque-se. A conta do
 *   provedor é uma só; um número que gerou reclamação precisa poder ser
 *   barrado para todos os clientes de uma vez, antes que a operadora bloqueie
 *   a conta master e derrube o SMS de todo mundo.
 *
 * O índice único é parcial por isso: `(companyId, number)` não impediria dois
 * bloqueios globais do mesmo número, porque NULL nunca é igual a NULL em SQL.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("SmsOptOuts", {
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
        allowNull: true
      },
      /** só dígitos, com DDI — mesma normalização usada no envio */
      number: {
        type: DataTypes.STRING,
        allowNull: false
      },
      /** de onde veio: reply | manual | provider | global */
      source: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "manual"
      },
      reason: {
        type: DataTypes.TEXT,
        allowNull: true
      },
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

    // Um descadastro por empresa e número...
    await queryInterface.addIndex("SmsOptOuts", ["companyId", "number"], {
      unique: true,
      name: "sms_opt_outs_company_number",
      where: { companyId: { [require("sequelize").Op.ne]: null } } as any
    });

    // ...e um bloqueio global por número. Índice separado porque NULL não é
    // igual a NULL: o índice acima deixaria o mesmo número global entrar N vezes.
    await queryInterface.addIndex("SmsOptOuts", ["number"], {
      unique: true,
      name: "sms_opt_outs_global_number",
      where: { companyId: null } as any
    });
  },

  down: (queryInterface: QueryInterface) =>
    queryInterface.dropTable("SmsOptOuts")
};
