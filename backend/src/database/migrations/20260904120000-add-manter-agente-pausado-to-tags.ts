import { QueryInterface, DataTypes } from "sequelize";

// A coluna do Kanban que NÃO deixa o agente de IA ser retomado.
//
// Enquanto o card estiver nela, nenhum dos caminhos que despausam o agente
// dispara: nem devolver para a fila, nem finalizar o atendimento, nem a ação
// "Retomar o agente de IA" de uma automação, nem o job que despausa por
// inatividade. Só SAIR da coluna solta o robô.
//
// Nasce FALSE em todas as linhas, e o padrão é o ponto: as 189 colunas de
// Kanban da base (medidas em 2026-09-04) vieram de antes desta configuração, e
// qualquer outro padrão mudaria o comportamento de todas as empresas por efeito
// de um deploy — silenciando a IA em quadros inteiros sem ninguém ter pedido.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Tags", "manterAgentePausado", {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Tags", "manterAgentePausado");
  }
};
