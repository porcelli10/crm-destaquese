import { QueryInterface, DataTypes } from "sequelize";

/*
 * "Ver todas as conversas" por usuário (19/10/2026, pedido do Fabio).
 *
 * Ligado, um usuário de perfil `user` enxerga os atendimentos de toda a
 * empresa, como o admin: o "Todos" da lista, o quadro inteiro do Kanban, a
 * conversa de outro atendente e o tempo real dela. Não dá nenhum outro poder
 * de admin. Nasce DESLIGADO: ligar num deploy mostraria a cada atendente a
 * conversa dos colegas sem ninguém ter decidido.
 */
module.exports = {
  up: (queryInterface: QueryInterface) =>
    queryInterface.addColumn("Users", "verTodasConversas", {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    }),

  down: (queryInterface: QueryInterface) =>
    queryInterface.removeColumn("Users", "verTodasConversas")
};
