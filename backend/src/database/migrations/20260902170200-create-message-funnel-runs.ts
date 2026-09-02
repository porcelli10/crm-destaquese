import { QueryInterface, DataTypes } from "sequelize";

/**
 * Uma linha por VEZ que um funil rodou num atendimento.
 *
 * ## Ela existe porque o funil precisa poder PARAR NO MEIO
 *
 * Decisão do Fabio em 2026-09-02: janela de 24h fechada **encerra a sequência
 * inteira**, e não só pula o passo. O argumento é o certo — mandar o passo 4
 * para quem nunca recebeu o 2 é pior do que não mandar nada.
 *
 * Só que os passos já estão na fila do Redis, cada um com o próprio `delay`.
 * Cancelar job agendado é frágil (id, retentativa, fila reiniciada). Uma linha
 * de estado resolve sem depender disso: **cada passo lê a execução antes de
 * disparar** e desiste se ela não estiver mais `andando`. Quem para, escreve o
 * motivo aqui e todos os passos seguintes morrem sozinhos.
 *
 * De quebra é isso que faz os passos sobreviverem a um restart do Redis com
 * rastro: a execução fica `andando` e a tela mostra que ela ficou pelo
 * caminho, em vez de sumir sem uma linha em lugar nenhum.
 *
 * ## `funnelName` é FOTOGRAFIA
 *
 * Copiado no instante em que a execução começa, como `Tickets.closeReason` e
 * `KanbanAutomationRuns.automationName`. Renomear o funil amanhã não pode
 * reescrever o que o histórico já contou, e apagá-lo não pode apagar o
 * registro de que ele rodou — daí `funnelId` ser SET NULL e o nome ficar.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("MessageFunnelRuns", {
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
      funnelId: {
        type: DataTypes.INTEGER,
        references: { model: "MessageFunnels", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      /** Fotografia. Ver acima. */
      funnelName: { type: DataTypes.STRING, allowNull: true },
      /**
       * CASCADE: execução de atendimento apagado não descreve mais nada.
       * Mesma régua de `KanbanAutomationRuns.ticketId`.
       */
      ticketId: {
        type: DataTypes.INTEGER,
        references: { model: "Tickets", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      /**
       * A coluna que disparou. É por ela que a guarda sabe se o card saiu —
       * arrastar o card é o botão de cancelar que a pessoa já tem.
       */
      tagId: {
        type: DataTypes.INTEGER,
        references: { model: "Tags", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      /**
       * `andando` | `concluido` | `parado`.
       *
       * Lista fechada em `helpers/statusDoFunil`, e não ENUM do Postgres:
       * acrescentar valor a um tipo enum exige `ALTER TYPE`, e o
       * `docker-entrypoint.sh` engole erro de migration — a coluna nova
       * falharia calada. Mesma decisão de `TicketCloseReasons.outcome`.
       */
      status: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "andando"
      },
      /** "o cliente respondeu", "a janela de 24h fechou", "o card saiu da coluna". */
      stoppedReason: { type: DataTypes.STRING, allowNull: true },
      /** Em qual passo parou, para a tela não obrigar a contar na mão. */
      stoppedAtPosition: { type: DataTypes.INTEGER, allowNull: true },
      /**
       * O instante em que a sequência começou — a régua da guarda de resposta.
       *
       * Coluna própria, e não `createdAt`: se um dia a execução for recriada
       * ou reprocessada, `createdAt` mudaria e a guarda passaria a ignorar
       * respostas que vieram antes.
       */
      startedAt: { type: DataTypes.DATE, allowNull: false },
      finishedAt: { type: DataTypes.DATE, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    /* A consulta da tela: "o que rodou nesta empresa, mais recente primeiro". */
    await queryInterface.addIndex(
      "MessageFunnelRuns",
      ["companyId", "createdAt"],
      { name: "message_funnel_runs_company_created" }
    );

    /*
     * A consulta do disparo, que roda uma vez por passo: "esta execução ainda
     * vale?". E também a que impede o mesmo funil de ser agendado duas vezes
     * no mesmo card enquanto um já está andando.
     */
    await queryInterface.addIndex(
      "MessageFunnelRuns",
      ["ticketId", "status"],
      { name: "message_funnel_runs_ticket_status" }
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("MessageFunnelRuns");
  }
};
