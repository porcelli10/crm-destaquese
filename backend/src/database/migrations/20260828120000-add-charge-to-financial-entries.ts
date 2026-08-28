import { QueryInterface, DataTypes } from "sequelize";

// Cobrança de uma conta a receber, pelo WhatsApp e por SMS.
//
// As duas colunas respondem "já cobrei este?" — a pergunta que o lojista faz
// olhando a lista, e que hoje não tem resposta em lugar nenhum. Sem elas, a
// única forma de saber seria abrir a conversa do cliente e procurar.
//
// `chargeCount` existe além do carimbo porque a segunda cobrança é uma
// informação diferente da primeira: uma é lembrete, três é insistência. É
// também o que a régua automática vai precisar ler para não repetir sozinha o
// que uma pessoa já mandou à mão.
//
// **Não guardam O QUE foi enviado.** A mensagem fica na conversa do WhatsApp
// (com `origin: "system"`, como todo envio automático) e, no SMS, no relatório
// do provedor. Uma terceira cópia aqui envelheceria sozinha — é a mesma razão
// de o corpo do template ser buscado na fonte no instante do envio.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("FinancialEntries", "lastChargedAt", {
      type: DataTypes.DATE,
      allowNull: true
    });

    await queryInterface.addColumn("FinancialEntries", "chargeCount", {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("FinancialEntries", "lastChargedAt");
    await queryInterface.removeColumn("FinancialEntries", "chargeCount");
  }
};
