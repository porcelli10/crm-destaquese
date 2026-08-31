import { QueryInterface, DataTypes } from "sequelize";

// O registro de EXECUÇÃO das automações do Kanban.
//
// Até aqui elas não deixavam rastro nenhum: o `ExecuteAutomationActionsService`
// só escrevia no log do container, e o log some. As perguntas que ficavam sem
// resposta são as caras — "este lead já recebeu o template de avaliação?",
// "por que o cliente foi cutucado duas vezes?", "a automação da coluna Fechado
// ainda está funcionando?". A única forma de responder era um
// `docker service logs` com grep, por alguém com acesso à VPS.
//
// **Uma linha por AUTOMAÇÃO executada, não por ação.** Uma automação tem uma
// lista de ações que rodam em ordem, e o que se lê é "a automação X rodou neste
// card e eis o que cada passo dela fez". As ações vão no `actions` (JSON), que é
// o que a gaveta abre no chevron. Uma linha por ação encheria a tabela e
// perderia o agrupamento que a tela mostra.
//
// **Fotografia, como em `TicketEvents` e `Tickets.closeReason`.** `automationName`
// e `columnName` são copiados no instante da execução: renomear a automação ou a
// coluna amanhã não pode reescrever o que a tela já contou. Por isso as duas FKs
// são SET NULL — apagar a automação não apaga o histórico dela, que é justamente
// quando alguém vai querer olhar.
//
// **O ticket é CASCADE**, ao contrário das outras duas. Mesma razão do
// `TicketEvents`: execução de atendimento apagado não descreve mais nada, e o
// `DELETE /tickets/:id` existe no menu do próprio ticket. É também o que evita
// linha órfã sem card para mostrar.
//
// Volume medido antes de escrever (2026-08-31): **1.383 trocas de coluna em 7
// dias**, 932 delas em empresas com automação ativa — ~130/dia entram numa
// coluna, e só parte tem automação. A tabela cresce devagar; não precisa de
// poda hoje, e quando precisar a régua é `createdAt`.
//
// **O registro começa no deploy.** Não há como reconstruir execução que não foi
// gravada, e inventar linha a partir do estado atual afirmaria uma hora que
// ninguém conhece — mesma régua da linha do tempo do atendimento.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("KanbanAutomationRuns", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      // CASCADE: execução de atendimento apagado não descreve mais nada.
      ticketId: {
        type: DataTypes.INTEGER,
        references: { model: "Tickets", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      // Redundante com o ticket, e de propósito: é por ele que a consulta
      // filtra sem um join, e é o primeiro campo de todo índice aqui.
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      // SET NULL: apagar a automação não pode apagar o histórico dela. O nome
      // copiado abaixo é o que mantém a linha legível depois disso.
      automationId: {
        type: DataTypes.INTEGER,
        references: { model: "KanbanAutomations", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      // A coluna em que a automação está pendurada. SET NULL pela mesma razão,
      // e é por ela que a gaveta é aberta a partir do cabeçalho da coluna.
      tagId: {
        type: DataTypes.INTEGER,
        references: { model: "Tags", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      // Fotografia dos nomes, no instante da execução.
      automationName: { type: DataTypes.STRING, allowNull: true },
      columnName: { type: DataTypes.STRING, allowNull: true },
      // O que disparou: "on_enter" | "on_leave" | "idle". Sem ENUM do Postgres
      // — acrescentar um gatilho viraria um ALTER TYPE, e a lista vai crescer.
      event: { type: DataTypes.STRING, allowNull: true },
      // "sucesso" | "falha" | "parcial". "parcial" existe porque a fila de
      // ações é best-effort: uma ação que falha NÃO interrompe as seguintes, e
      // colapsar isso em sucesso/falha esconderia justamente o caso que se vai
      // investigar.
      status: { type: DataTypes.STRING, allowNull: false },
      // JSON: [{ type, ok, motivo }] — uma entrada por ação, na ordem em que
      // rodaram. É o que a gaveta abre no chevron.
      actions: { type: DataTypes.TEXT, allowNull: true },
      createdAt: { type: DataTypes.DATE(6), allowNull: false },
      updatedAt: { type: DataTypes.DATE(6), allowNull: false }
    });

    // A gaveta abre POR COLUNA e ordena pelo mais recente — este índice é
    // exatamente a consulta dela.
    await queryInterface.addIndex("KanbanAutomationRuns", {
      name: "idx_kar_company_tag_created",
      fields: ["companyId", "tagId", "createdAt"]
    });

    // E o card do ticket pergunta "o que já rodou aqui?".
    await queryInterface.addIndex("KanbanAutomationRuns", {
      name: "idx_kar_ticket_created",
      fields: ["ticketId", "createdAt"]
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("KanbanAutomationRuns");
  }
};
