import { QueryInterface, DataTypes } from "sequelize";

/**
 * Quem escreveu cada mensagem enviada.
 *
 * Até aqui o banco não registrava isso em lugar nenhum. O Dashboard e os
 * Relatórios inferem "IA" por `Tickets.userId IS NULL`, que é uma aproximação
 * no nível do ATENDIMENTO — não serve para dizer, mensagem a mensagem, se
 * quem respondeu foi uma pessoa.
 *
 * `origin` assume:
 *
 * | valor    | significado                                        |
 * |----------|----------------------------------------------------|
 * | `user`   | pessoa, escrevendo pelo CRM (o `userId` diz quem)   |
 * | `phone`  | pessoa, escrevendo pelo app do celular             |
 * | `ai`     | o agente de IA, via `POST /api/messages/send`       |
 * | `system` | campanha, aviso de O.S., agendamento, automação     |
 * | NULO     | mensagem anterior a 2026-08-07, origem desconhecida |
 *
 * **Nulo é honesto e precisa continuar existindo.** As 21 mil mensagens que já
 * estão no banco não têm como ser classificadas depois do fato: preencher
 * qualquer valor nelas seria inventar histórico. A tela mostra ícone só onde
 * há certeza.
 *
 * `phone` só é distinguível no canal `official`, onde a Coexistência entrega o
 * eco do celular num field próprio (`smb_message_echoes`). No Baileys a
 * mensagem enviada pelo CRM e a enviada pelo celular voltam pelo mesmo eco e
 * seriam indistinguíveis — na prática isso não afeta esta operação, que hoje
 * é 100% canal oficial.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Messages", "origin", {
      type: DataTypes.STRING,
      allowNull: true
    });

    await queryInterface.addColumn("Messages", "userId", {
      type: DataTypes.INTEGER,
      references: { model: "Users", key: "id" },
      onUpdate: "CASCADE",
      // SET NULL: atendente desligado não pode apagar a mensagem que ele
      // enviou, nem o fato de que foi um humano quem respondeu.
      onDelete: "SET NULL",
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Messages", "userId");
    await queryInterface.removeColumn("Messages", "origin");
  }
};
