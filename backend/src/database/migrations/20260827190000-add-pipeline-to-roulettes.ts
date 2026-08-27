import { QueryInterface, DataTypes } from "sequelize";

// Para qual FUNIL o lead da roleta vai.
//
// Até aqui a campanha escolhia só a COLUNA, e o funil vinha de carona
// (`SetTicketKanbanColumnService` carimba o `pipelineId` da coluna de
// destino). Isso quebra em dois casos, e os dois são reais:
//
//   1. **Funil sem coluna nenhuma.** Medido em 2026-08-27: a Empresa 1 tem os
//      funis "Principal" e "Roleta", e o "Roleta" — criado justamente para
//      receber estes leads — está VAZIO. Sem coluna para escolher, não havia
//      como mandar o lead para lá.
//   2. **Seletor que mistura os funis.** A lista de colunas vinha inteira, de
//      todos os funis, sem dizer de qual é cada uma. Com dois quadros usando
//      "Fechado" ou "Suporte", o admin escolhia às cegas.
//
// SET NULL, nunca CASCADE: apagar um funil não pode levar a campanha junto —
// o QR já está impresso no balcão. Sem funil, o lead volta ao comportamento
// de sempre (o quadro padrão da empresa).

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Roulettes", "pipelineId", {
      type: DataTypes.INTEGER,
      allowNull: true,
      references: { model: "Pipelines", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Roulettes", "pipelineId");
  }
};
