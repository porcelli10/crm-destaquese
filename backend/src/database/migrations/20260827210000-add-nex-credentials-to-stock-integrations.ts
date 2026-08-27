import { QueryInterface, DataTypes } from "sequelize";

/**
 * A quarta origem do estoque: o CRM **puxa** do Nex logando com a credencial da
 * loja, sem nada instalado na máquina dela.
 *
 * ## Por que colunas próprias, e não o `token`/`baseUrl` que já existem
 *
 * As origens anteriores se autenticam com UM segredo (um token) contra UM
 * endereço. O Nex é diferente: precisa de **e-mail e senha** — é login de
 * pessoa, não chave de API. Espremer isso em `token`/`baseUrl` faria cada
 * leitura ter de adivinhar, pelo `provider`, se `token` é um Bearer ou uma
 * senha. Colunas com nome próprio dizem o que são.
 *
 * ## A senha entra CIFRADA
 *
 * `nexPassword` guarda o valor já cifrado por `segredoDeIntegracao` (AES-GCM,
 * chave derivada da `JWT_SECRET`). É o login inteiro do lojista no Nex — emite
 * nota, vê o financeiro —, então um dump do banco não pode revelá-lo. O
 * `token` do Minha Loja Conectada continua em texto puro por ser credencial
 * escopada e anterior a esta régua; a diferença é deliberada, não descuido.
 *
 * `provider = "nex"` mora na mesma tabela, sob o índice único `(companyId,
 * provider)` que a migration de 2026-08-27 criou — então a loja pode ter Nex,
 * PEDRINHO e Minha Loja Conectada como linhas independentes, cada uma com seu
 * histórico de sincronização.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.transaction(async transaction => {
      await queryInterface.addColumn(
        "StockIntegrations",
        "nexEmail",
        { type: DataTypes.STRING, allowNull: true },
        { transaction }
      );
      await queryInterface.addColumn(
        "StockIntegrations",
        "nexPassword",
        { type: DataTypes.TEXT, allowNull: true },
        { transaction }
      );
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.transaction(async transaction => {
      await queryInterface.removeColumn("StockIntegrations", "nexPassword", {
        transaction
      });
      await queryInterface.removeColumn("StockIntegrations", "nexEmail", {
        transaction
      });
    });
  }
};
