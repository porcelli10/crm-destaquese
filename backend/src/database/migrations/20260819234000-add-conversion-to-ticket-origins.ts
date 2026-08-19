import { QueryInterface, DataTypes } from "sequelize";

// A trava contra conversão duplicada, do lado do Google.
//
// É a mesma que `TicketReferrals` tem para a Meta, e existe pela mesma razão:
// evento de conversão não se apaga depois de enviado — ele já entrou na
// otimização da campanha e passa a distorcer para quem o anúncio é mostrado.
//
// `conversionSentAt` é gravado ANTES do envio, com `WHERE conversionSentAt IS
// NULL`, e volta a nulo se o envio falhar. Quem não conseguir marcar, desiste.
//
// Estas colunas NÃO nasceram junto com a tabela, de propósito: naquele momento
// a devolução de conversão ao Google era uma decisão em aberto, e coluna que
// existe sem uso vira dívida. Entraram quando a decisão foi tomada.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("TicketOrigins", "conversionSentAt", {
      type: DataTypes.DATE,
      allowNull: true
    });

    // O valor enviado, para conferir contra o relatório do Google depois.
    await queryInterface.addColumn("TicketOrigins", "conversionValue", {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: true
    });

    // O último motivo de falha, para a tela responder "está funcionando?" sem
    // ninguém abrir log de container.
    await queryInterface.addColumn("TicketOrigins", "conversionError", {
      type: DataTypes.TEXT,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("TicketOrigins", "conversionError");
    await queryInterface.removeColumn("TicketOrigins", "conversionValue");
    await queryInterface.removeColumn("TicketOrigins", "conversionSentAt");
  }
};
