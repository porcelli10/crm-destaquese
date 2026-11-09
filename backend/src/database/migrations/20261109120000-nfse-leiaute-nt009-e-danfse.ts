import { QueryInterface, DataTypes } from "sequelize";

/**
 * NFS-e: revisão do leiaute (NT 009) e DANFSe oficial (2026-11-09).
 *
 * FiscalSettings — opções que antes eram fixas no XML:
 * - `tributacaoIss`: 1 tributável (padrão, o comportamento de antes),
 *   2 imunidade, 4 não incidência;
 * - `tipoImunidade`: só com imunidade;
 * - `issRetidoPeloTomador`: tomador EMPRESA retém o ISS (nasce false, o de antes);
 * - `codigoNbs`: NBS do serviço (9 dígitos);
 * - `percentualTributosSN`: % aproximado dos tributos do Simples (Lei 12.741);
 * - `ibsCbsCst`, `ibsCbsClassTrib`, `ibsCbsIndOp`: grupo IBS/CBS da reforma.
 *   Nulos = o grupo não vai — ninguém declara uma tributação que o contador
 *   não conferiu.
 *
 * ServiceInvoices — `danfsePdf`: o PDF OFICIAL baixado do portal, guardado
 * porque o endpoint oscila. Poucos KB por nota; vai no backup do banco.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.transaction(async transaction => {
      const fs = "FiscalSettings";
      await queryInterface.addColumn(fs, "tributacaoIss",
        { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 }, { transaction });
      await queryInterface.addColumn(fs, "tipoImunidade",
        { type: DataTypes.INTEGER, allowNull: true }, { transaction });
      await queryInterface.addColumn(fs, "issRetidoPeloTomador",
        { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, { transaction });
      await queryInterface.addColumn(fs, "codigoNbs",
        { type: DataTypes.STRING, allowNull: true }, { transaction });
      await queryInterface.addColumn(fs, "percentualTributosSN",
        { type: DataTypes.DECIMAL(5, 2), allowNull: true }, { transaction });
      await queryInterface.addColumn(fs, "ibsCbsCst",
        { type: DataTypes.STRING, allowNull: true }, { transaction });
      await queryInterface.addColumn(fs, "ibsCbsClassTrib",
        { type: DataTypes.STRING, allowNull: true }, { transaction });
      await queryInterface.addColumn(fs, "ibsCbsIndOp",
        { type: DataTypes.STRING, allowNull: true }, { transaction });

      await queryInterface.addColumn("ServiceInvoices", "danfsePdf",
        { type: DataTypes.BLOB, allowNull: true }, { transaction });
      await queryInterface.addColumn("ServiceInvoices", "danfseBaixadoEm",
        { type: DataTypes.DATE, allowNull: true }, { transaction });
      await queryInterface.addColumn("ServiceInvoices", "leiaute",
        { type: DataTypes.STRING, allowNull: true }, { transaction });
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.transaction(async transaction => {
      for (const c of [
        "tributacaoIss", "tipoImunidade", "issRetidoPeloTomador", "codigoNbs",
        "percentualTributosSN", "ibsCbsCst", "ibsCbsClassTrib", "ibsCbsIndOp"
      ]) {
        await queryInterface.removeColumn("FiscalSettings", c, { transaction });
      }
      for (const c of ["danfsePdf", "danfseBaixadoEm", "leiaute"]) {
        await queryInterface.removeColumn("ServiceInvoices", c, { transaction });
      }
    });
  }
};
