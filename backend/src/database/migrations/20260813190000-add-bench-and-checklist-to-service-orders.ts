import { QueryInterface, DataTypes } from "sequelize";

/**
 * Bancada, comissão e checklist de entrada na O.S.
 *
 * A O.S. já tinha `accessories`, `condition` e `devicePassword` — texto livre.
 * O que faltava:
 *
 * - **`checklist`** — o estado do aparelho item a item, em JSON. Texto livre
 *   descreve o que o atendente lembrou de escrever; checklist obriga a passar
 *   por cada ponto. É o que evita a discussão "meu celular não estava
 *   riscado" na entrega, e por isso vai impresso no PDF.
 *
 * - **`technicianId`** — quem está com o aparelho na bancada. Sem isso, "onde
 *   está o iPhone do João" se responde gritando na oficina. É diferente do
 *   `userId`, que é quem ABRIU a O.S. (o atendente do balcão).
 *
 * Esta migration chegou a ter colunas de comissão do técnico
 * (`commissionRate`/`commissionValue` na O.S. e `commissionRate` no usuário).
 * Foram retiradas antes de qualquer deploy, por decisão de 2026-08-13: nenhuma
 * coluna de comissão existiu no banco em momento nenhum, e por isso não há
 * migration de remoção — não há o que remover.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("ServiceOrders", "checklist", {
      type: DataTypes.TEXT,
      allowNull: true
    });

    await queryInterface.addColumn("ServiceOrders", "technicianId", {
      type: DataTypes.INTEGER,
      references: { model: "Users", key: "id" },
      onUpdate: "CASCADE",
      // Técnico desligado não pode levar a O.S. junto.
      onDelete: "SET NULL",
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("ServiceOrders", "checklist");
    await queryInterface.removeColumn("ServiceOrders", "technicianId");
  }
};
