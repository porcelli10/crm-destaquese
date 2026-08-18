import { QueryInterface, DataTypes } from "sequelize";

/**
 * Marca a MENSAGEM que veio de uma importação de histórico, e não de uma
 * conversa que aconteceu no CRM.
 *
 * `Tickets.importedHistory` já existia e resolve o caso em que a importação
 * cria o atendimento. Ele não alcança o caso em que a conversa antiga é
 * ANEXADA a um atendimento real — e é aí que a métrica quebra:
 *
 * `ReportService/messageTimes` mede o tempo até a 1ª resposta com
 * `min("createdAt")` sobre as mensagens do ticket. Anexando seis meses de
 * conversa a um ticket criado em agosto, o par
 * primeira-do-cliente → primeira-resposta passa a ser o de FEVEREIRO, e o
 * resultado é carimbado no dia de criação do ticket (agosto). O número não
 * fica vazio nem dá erro: fica errado, medindo uma conversa que não é a
 * daquele atendimento.
 *
 * Medido antes de importar o backup do CRM antigo do Igor - IBTECH
 * (2026-08-18): 6.304 dos 6.508 atendimentos da empresa 9 receberiam conversa
 * anterior. Ou seja, praticamente todo o Relatório daquela empresa.
 *
 * É também o que permite desfazer uma importação inteira sem tocar em nada
 * real, do mesmo jeito que a marca do ticket.
 */
module.exports = {
  up: (queryInterface: QueryInterface) =>
    queryInterface.addColumn("Messages", "importedHistory", {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    }),

  down: (queryInterface: QueryInterface) =>
    queryInterface.removeColumn("Messages", "importedHistory")
};
