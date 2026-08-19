import { QueryInterface, DataTypes } from "sequelize";

// Os motivos de finalização que a EMPRESA cadastra.
//
// A lista é por empresa e não fixa no código porque o vocabulário muda com o
// ramo: uma assistência técnica fecha por "Orçamento recusado" e "Aparelho
// retirado", uma operação de vendas por "Comprou" e "Sem interesse". Uma lista
// única no código obrigaria todo mundo a usar as palavras de um só.
//
// Texto livre puro também não serviria: 200 jeitos de escrever "resolvido" não
// somam num relatório. Daí a lista fechada aqui, e a observação livre no
// próprio ticket para o que a lista não cobre.
//
// NÃO existe apagar de verdade: `DELETE` desativa (`active = false`), a mesma
// régua de `Products`. Um motivo apagado deixaria órfãos os atendimentos que já
// foram fechados por ele, e o filtro do relatório deixaria de encontrá-los.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("TicketCloseReasons", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      name: {
        type: DataTypes.STRING,
        allowNull: false
      },
      // Desativado some do modal de finalizar, mas continua explicando os
      // atendimentos já fechados por ele — inclusive no filtro do relatório.
      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      // A ordem em que aparecem no modal. Ordem alfabética colocaria "Outro"
      // no meio da lista, e ele é o último por natureza.
      position: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW
      }
    });

    // Dois motivos com o mesmo nome na mesma empresa quebram justamente o que
    // eles existem para produzir: o relatório mostraria duas barras iguais e
    // ninguém saberia qual escolher no modal. Entre empresas o nome se repete o
    // tempo todo — "Resolvido" vai existir em todas.
    await queryInterface.addIndex("TicketCloseReasons", ["companyId", "name"], {
      unique: true,
      name: "ticket_close_reasons_company_name_unique"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("TicketCloseReasons");
  }
};
