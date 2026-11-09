import { QueryInterface, DataTypes } from "sequelize";

/**
 * `StockIntegrations.stockCodes`: códigos internos da origem cujo SALDO é de
 * verdade, além dos grupos de `stockGroups` (2026-11-09, Rei do Celular).
 *
 * O grupo do GestãoClick não separa sozinho o acessório de prateleira: dos 58
 * itens que a loja listou para a Bia oferecer, 37 estavam SEM grupo. Mover os 37
 * de grupo seria trabalho da loja; a lista de códigos (`codigo_interno`, o mesmo
 * nome das fotos que ela mandou) cobre sem mexer no cadastro de lá. Produto
 * novo entra quando alguém acrescenta o código — o grupo continua valendo para
 * quem preferir cadastrar por ele.
 *
 * `NULL` = desligado. Os dois campos se SOMAM: grupo OU código.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("StockIntegrations", "stockCodes", {
      type: DataTypes.JSONB,
      allowNull: true,
      defaultValue: null
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("StockIntegrations", "stockCodes");
  }
};
