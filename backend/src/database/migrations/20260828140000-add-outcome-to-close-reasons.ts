import { QueryInterface, DataTypes } from "sequelize";

// O que cada motivo de finalização significa para o negócio: ganho, perda ou
// nenhum dos dois.
//
// Sem esta coluna o relatório sabe DE ONDE o lead veio (Meta, Google) e POR QUE
// o atendimento fechou, mas não consegue cruzar as duas coisas numa taxa: a
// lista de motivos é livre por empresa, e o CRM não tem como adivinhar que
// "Venda concluída" é o desfecho bom e "Cliente não respondeu" não é.
//
// **Nasce `neutro` em todas as linhas, e o default é o ponto.** Os 29 motivos
// já cadastrados vieram de antes; marcá-los como `perda` faria toda empresa
// abrir o relatório com 0% de fechamento — um número errado com cara de
// medição — e como `ganho`, 100%. Neutro é o que diz "ninguém classificou
// ainda", e é ele que faz a tela PEDIR a classificação em vez de exibir um
// percentual inventado.
//
// STRING e não ENUM do Postgres: acrescentar um valor a um tipo enum exige
// `ALTER TYPE`, que numa migration engolida pelo `docker-entrypoint.sh` falha
// em silêncio. A lista de permitidos mora em `helpers/resultadoDoMotivo.ts`,
// que é quem valida na gravação — a mesma escolha de `TicketOrigins.plataforma`.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("TicketCloseReasons", "outcome", {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: "neutro"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("TicketCloseReasons", "outcome");
  }
};
