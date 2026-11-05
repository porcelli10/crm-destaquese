import { QueryInterface, DataTypes } from "sequelize";

/**
 * Dados do TOMADOR (o cliente) em campos próprios, para a NFS-e (Fase 2).
 *
 * Até aqui a O.S. guardava documento e endereço como texto livre — medido em
 * 2026-11-05: das 751 O.S. da base, 83 tinham CPF/CNPJ e 59 endereço, tudo num
 * campo só. A nota exige o endereço separado e o código IBGE da cidade.
 *
 * `ServiceOrders.address` (o texto) FICA: é o que o PDF imprime e o que as O.S.
 * antigas têm. Quando os campos separados vêm preenchidos, o servidor monta o
 * texto a partir deles. Nenhum dado existente é alterado.
 *
 * Os mesmos campos entram em `Contacts`, para a próxima O.S. do mesmo cliente
 * já vir preenchida. Todas as colunas são nulas, então o ALTER é só catálogo
 * no Postgres — não reescreve as 140 mil linhas de contatos.
 */
const ENDERECO = {
  addressZip: { type: DataTypes.STRING, allowNull: true },
  addressStreet: { type: DataTypes.STRING, allowNull: true },
  addressNumber: { type: DataTypes.STRING, allowNull: true },
  addressComplement: { type: DataTypes.STRING, allowNull: true },
  addressDistrict: { type: DataTypes.STRING, allowNull: true },
  addressCity: { type: DataTypes.STRING, allowNull: true },
  addressState: { type: DataTypes.STRING, allowNull: true },
  addressCityCode: { type: DataTypes.STRING, allowNull: true }
};

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.transaction(async transaction => {
      await queryInterface.addColumn(
        "ServiceOrders",
        "customerEmail",
        { type: DataTypes.STRING, allowNull: true },
        { transaction }
      );
      await queryInterface.addColumn(
        "Contacts",
        "document",
        { type: DataTypes.STRING, allowNull: true },
        { transaction }
      );
      // eslint-disable-next-line no-restricted-syntax
      for (const [coluna, def] of Object.entries(ENDERECO)) {
        // eslint-disable-next-line no-await-in-loop
        await queryInterface.addColumn("ServiceOrders", coluna, def, { transaction });
        // eslint-disable-next-line no-await-in-loop
        await queryInterface.addColumn("Contacts", coluna, def, { transaction });
      }
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.transaction(async transaction => {
      await queryInterface.removeColumn("ServiceOrders", "customerEmail", { transaction });
      await queryInterface.removeColumn("Contacts", "document", { transaction });
      // eslint-disable-next-line no-restricted-syntax
      for (const coluna of Object.keys(ENDERECO)) {
        // eslint-disable-next-line no-await-in-loop
        await queryInterface.removeColumn("ServiceOrders", coluna, { transaction });
        // eslint-disable-next-line no-await-in-loop
        await queryInterface.removeColumn("Contacts", coluna, { transaction });
      }
    });
  }
};
