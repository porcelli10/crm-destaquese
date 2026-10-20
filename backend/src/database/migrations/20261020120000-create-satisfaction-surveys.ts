import { QueryInterface, DataTypes } from "sequelize";

/*
 * Pesquisa de satisfação ao finalizar o atendimento (20/10/2026, pedido do
 * Fabio). Uma linha por pesquisa ENVIADA; a nota entra na mesma linha quando
 * o cliente responde.
 *
 * Não é a `UserRatings` do atendechat: aquela só guarda notas (zero na base
 * inteira) e não tem como dizer "mandei e ninguém respondeu", que é metade do
 * que um relatório de satisfação precisa — a taxa de resposta.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("SatisfactionSurveys", {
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
      // O atendimento avaliado. Apagado o atendimento, a pesquisa não
      // descreve mais nada.
      ticketId: {
        type: DataTypes.INTEGER,
        references: { model: "Tickets", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      // A resposta chega por telefone, não por ticket: é pelo contato que o
      // webhook acha a pesquisa em aberto.
      contactId: {
        type: DataTypes.INTEGER,
        references: { model: "Contacts", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      whatsappId: {
        type: DataTypes.INTEGER,
        references: { model: "Whatsapps", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      // Quem atendeu. NULO = ninguém do CRM (a FixIA). SET NULL: apagar o
      // usuário não apaga a nota que o cliente deu.
      userId: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      // O nome copiado: a nota continua dizendo de quem era depois que o
      // usuário sai da equipe.
      userName: { type: DataTypes.STRING, allowNull: true },
      sentAt: { type: DataTypes.DATE, allowNull: false },
      // Até quando a resposta vale. Uma mensagem que não é nota também a
      // encerra — ver ResponderPesquisaDeSatisfacaoService.
      expiresAt: { type: DataTypes.DATE, allowNull: false },
      rate: { type: DataTypes.INTEGER, allowNull: true },
      answeredAt: { type: DataTypes.DATE, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    // O webhook pergunta "este contato tem pesquisa em aberto?" a cada
    // mensagem recebida: o índice é o que faz essa pergunta não custar nada.
    await queryInterface.addIndex(
      "SatisfactionSurveys",
      ["companyId", "contactId", "expiresAt"],
      { name: "satisfaction_surveys_company_contact" }
    );
    // O relatório corta pelo envio.
    await queryInterface.addIndex(
      "SatisfactionSurveys",
      ["companyId", "sentAt"],
      { name: "satisfaction_surveys_company_sent" }
    );
  },

  down: (queryInterface: QueryInterface) =>
    queryInterface.dropTable("SatisfactionSurveys")
};
