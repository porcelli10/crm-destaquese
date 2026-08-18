import { QueryInterface, DataTypes } from "sequelize";

/**
 * O saldo da mesma peça nas OUTRAS unidades da loja.
 *
 * ## Uma linha por produto, e não uma por unidade
 *
 * O caminho óbvio seria uma tabela `ProductStockByUnit` — e ela duplicaria o
 * catálogo: 5.059 produtos x N unidades de linhas para guardar um número que
 * vive no sistema do cliente e muda a cada venda. Aqui o produto continua
 * sendo UMA linha; a quantidade de fora é uma coluna ao lado da de dentro.
 *
 * ## E por que não somar tudo em `stock`
 *
 * Porque as duas quantidades respondem perguntas diferentes. `stock` é o que
 * está NESTA prateleira: é ele que decide o `available` do agente de IA e a
 * baixa automática pela O.S. Somando, o agente diria "temos" de uma peça que
 * está em outra cidade, o cliente viria buscar e não teria — e a O.S. daria
 * baixa numa peça que ninguém tem em mãos.
 *
 * Separadas, a resposta honesta aparece sozinha: "tenho 3 aqui e 8 na outra
 * unidade, posso transferir".
 *
 * ## `NULL` não é zero
 *
 * `NULL` = nunca consultado. Zero = consultado, e não tem em nenhuma outra
 * unidade. Zerar por padrão faria o painel afirmar que não existe peça em
 * outro lugar sem nunca ter perguntado — e é justamente a afirmação que este
 * campo existe para poder fazer.
 *
 * `stockOtherUnitsAt` é a idade do dado, e serve a duas coisas: a tela dizer
 * "consultado às 17:32" em vez de apresentar um número sem data, e o serviço
 * evitar repetir a chamada — a API do Minha Loja Conectada aceita **60
 * requisições por minuto** (`x-ratelimit-limit: 60`), e o detalhe custa uma
 * chamada POR PRODUTO.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Products", "stockOtherUnits", {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: true,
      defaultValue: null
    });

    await queryInterface.addColumn("Products", "stockOtherUnitsAt", {
      type: DataTypes.DATE,
      allowNull: true,
      defaultValue: null
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Products", "stockOtherUnits");
    await queryInterface.removeColumn("Products", "stockOtherUnitsAt");
  }
};
