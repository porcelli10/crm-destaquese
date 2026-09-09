import { QueryInterface, DataTypes } from "sequelize";

/*
 * `Tickets.lastMessageFromMe` — quem falou por último naquele atendimento.
 *
 * Existe pelo mesmo motivo de `lastMessage`: o card do Kanban precisa disso e
 * não pode pagar uma consulta em `Messages` para descobrir. Medido em
 * 2026-09-09, o `DISTINCT ON` que responderia isso na leitura custa 583 ms só
 * na IBTECH (480 mil mensagens), contra os ~31 ms da consulta que monta o
 * quadro inteiro — e o quadro recarrega a cada evento de socket.
 *
 * NULO quer dizer "não se sabe", nunca "foi o cliente": atendimento sem
 * mensagem nenhuma fica nulo, e é isso que impede o card de afirmar que
 * alguém está esperando resposta quando ninguém falou.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Tickets", "lastMessageFromMe", {
      type: DataTypes.BOOLEAN,
      allowNull: true,
      defaultValue: null
    });

    /*
     * Backfill: sem ele a coluna só ganharia valor no dia em que cada
     * atendimento recebesse uma mensagem nova, e o recurso nasceria vazio nos
     * atendimentos parados — que são justamente os que interessa marcar.
     *
     * Um `DISTINCT ON` sobre a tabela inteira: 1,2 s em 1,99 milhão de
     * mensagens, medido na produção antes de escrever. É uma varredura só, e
     * não uma subconsulta por ticket — a armadilha que os Relatórios já
     * documentam.
     *
     * O histórico importado ENTRA nesta conta, e é o certo: aqui a pergunta é
     * "qual foi a última mensagem desta conversa", e a data dela é a real.
     * Quem não deve alimentar isto daqui para a frente é a GRAVAÇÃO do
     * histórico, que não passa pelo CreateMessageService.
     */
    await queryInterface.sequelize.query(`
      UPDATE "Tickets" t
         SET "lastMessageFromMe" = u."fromMe"
        FROM (
          SELECT DISTINCT ON ("ticketId") "ticketId", "fromMe"
            FROM "Messages"
           ORDER BY "ticketId", "createdAt" DESC
        ) u
       WHERE u."ticketId" = t.id
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Tickets", "lastMessageFromMe");
  }
};
