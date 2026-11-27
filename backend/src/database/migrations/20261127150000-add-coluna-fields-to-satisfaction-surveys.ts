import { QueryInterface, DataTypes } from "sequelize";

/*
 * Pesquisa de satisfação disparada pela COLUNA do Kanban (2026-11-27, pedido
 * do Fabio): template com os botões "Excelente", "Boa" e "Pode melhorar"
 * antes do pedido de avaliação no Google.
 *
 * Mesma tabela da pesquisa ao finalizar: a leitura da resposta, a trava de
 * duas notas e "uma pesquisa em aberto por contato" já moram aqui.
 *
 * - `origem`: "finalizar" (a de sempre) ou "coluna".
 * - `escala`: "1a5" (a de sempre) ou "3" — Excelente 3, Boa 2, Pode melhorar
 *   1. O relatório antigo filtra "1a5", senão um "Boa" contaria como nota 2.
 * - `config`: fotografia da ação no envio (link do Google, textos, link para
 *   todos). A resposta chega horas depois e lê DAQUI: editar a automação no
 *   meio não muda o que vale para quem já recebeu.
 * - `googleLinkSentAt`: quando o link do Google foi mandado em resposta.
 * - `automationId`: qual automação mandou, sem FK — apagar a automação não
 *   apaga a nota.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("SatisfactionSurveys", "origem", {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: "finalizar"
    });
    await queryInterface.addColumn("SatisfactionSurveys", "escala", {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: "1a5"
    });
    await queryInterface.addColumn("SatisfactionSurveys", "config", {
      type: DataTypes.TEXT,
      allowNull: true
    });
    await queryInterface.addColumn("SatisfactionSurveys", "googleLinkSentAt", {
      type: DataTypes.DATE,
      allowNull: true
    });
    await queryInterface.addColumn("SatisfactionSurveys", "automationId", {
      type: DataTypes.INTEGER,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("SatisfactionSurveys", "automationId");
    await queryInterface.removeColumn("SatisfactionSurveys", "googleLinkSentAt");
    await queryInterface.removeColumn("SatisfactionSurveys", "config");
    await queryInterface.removeColumn("SatisfactionSurveys", "escala");
    await queryInterface.removeColumn("SatisfactionSurveys", "origem");
  }
};
