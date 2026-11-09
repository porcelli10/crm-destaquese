import { QueryInterface, DataTypes } from "sequelize";

/**
 * "A loja controla estoque?" passa a poder ser respondido POR PRODUTO
 * (2026-11-09, Rei do Celular).
 *
 * ## O problema
 *
 * A busca do agente decide uma vez por EMPRESA: se um produto qualquer tem
 * saldo positivo, todo zerado vira "em falta". Isso não serve para a loja que
 * mistura duas coisas: peça de conserto comprada por ENCOMENDA (saldo 0 ou
 * negativo no ERP, e mesmo assim se vende) e mercadoria de PRATELEIRA
 * (acessório: zerado é "acabou"). Na Rei do Celular são 1.684 peças por
 * encomenda e ~90 acessórios com saldo real no GestãoClick. Ligar o saldo para
 * a empresa inteira faria a Bia dizer "sem estoque" de toda peça de conserto;
 * deixar desligado (como estava desde 03/11) a impede de saber que o fone
 * acabou.
 *
 * ## `Products.tracksStock`
 *
 * - `true`  — este produto tem saldo de verdade: zerado é "em falta";
 * - `false` — o saldo daqui não diz nada (encomenda): disponibilidade
 *   desconhecida, por mais que a empresa controle estoque em outros itens;
 * - `NULL`  — não decidido: segue a regra da empresa, exatamente como antes.
 *   É o valor de TODO produto existente, então nenhuma loja muda de
 *   comportamento com esta migration.
 *
 * ## `StockIntegrations.stockGroups`
 *
 * Quem decide `tracksStock` é a sincronização: os grupos (categorias) da
 * origem listados aqui trazem o saldo e viram `true`; o resto vira `false`.
 * `NULL` = opção desligada (comportamento de antes). Hoje só o GestãoClick lê
 * a coluna.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Products", "tracksStock", {
      type: DataTypes.BOOLEAN,
      allowNull: true,
      defaultValue: null
    });
    await queryInterface.addColumn("StockIntegrations", "stockGroups", {
      type: DataTypes.JSONB,
      allowNull: true,
      defaultValue: null
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("StockIntegrations", "stockGroups");
    await queryInterface.removeColumn("Products", "tracksStock");
  }
};
