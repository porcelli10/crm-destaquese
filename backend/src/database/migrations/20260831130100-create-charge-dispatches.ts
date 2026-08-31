import { QueryInterface, DataTypes } from "sequelize";

/**
 * Cada cobrança que saiu: quando, por qual etapa, por quais canais, e o que
 * aconteceu em cada um.
 *
 * ## Uma tabela, três usos — e é por isso que ela existe
 *
 * 1. **Dedup da régua.** `chargeCount` diz quantas vezes o lançamento foi
 *    cobrado, e `lastChargedAt` quando foi a última — nenhum dos dois diz
 *    QUAL etapa já disparou. Sem isso, a etapa de D+7 mandaria de novo todo
 *    dia enquanto a conta continuasse vencida, porque a condição
 *    "venceu há 7 dias ou mais" continua verdadeira para sempre.
 * 2. **Histórico na tela.** "Já cobrei este?" hoje se responde por um carimbo;
 *    aqui se responde com a lista do que foi mandado e do que falhou.
 * 3. **A API do ERP do cliente.** É a resposta de `GET /api/charges` — o
 *    pedido de "consultar essas cobranças" de fora do painel.
 *
 * Três tabelas para isso divergiriam: a régua pularia uma cobrança que a tela
 * mostra como não enviada, e o ERP veria um terceiro número.
 *
 * ## O resultado por canal é JSONB, e guarda o MOTIVO
 *
 * `{"email":{"ok":true},"whatsapp":{"ok":false,"motivo":"janela_fechada"}}`.
 *
 * Guardar só um booleano de sucesso jogaria fora exatamente o que faz alguém
 * agir: "janela_fechada" pede um template, "sem_email" pede cadastro,
 * "sem_integracao" pede conectar a conta, e "recusado" pede olhar o provedor.
 * São quatro ações diferentes atrás do mesmo "não saiu".
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("ChargeDispatches", {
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
      /**
       * CASCADE: disparo de lançamento apagado não descreve mais nada.
       *
       * É o oposto da FK da etapa logo abaixo — ali o histórico continua
       * fazendo sentido sem a etapa ("foi cobrado em 12/08 por e-mail"), aqui
       * não sobra nem de quem era a dívida.
       */
      financialEntryId: {
        type: DataTypes.INTEGER,
        references: { model: "FinancialEntries", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      /**
       * SET NULL: apagar uma etapa da régua não pode apagar o registro de que
       * a cobrança saiu. `stepOffsetDays` e `stepName` abaixo são a fotografia
       * que sobrevive a isso — mesma decisão de `Tickets.closeReason` e do
       * `payload` do `TicketEvents`.
       */
      chargeRuleStepId: {
        type: DataTypes.INTEGER,
        references: { model: "ChargeRuleSteps", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      /**
       * O offset da etapa, COPIADO.
       *
       * É por ele que a dedup funciona, e é por isso que ele não pode depender
       * da etapa continuar existindo: renumerar a régua não pode fazer a
       * cobrança de D+7 sair de novo em todo mundo que já a recebeu.
       */
      stepOffsetDays: { type: DataTypes.INTEGER, allowNull: true },
      stepName: { type: DataTypes.STRING, allowNull: true },
      /**
       * `regua` (o job) ou `manual` (o botão do painel).
       *
       * A régua precisa saber o que uma PESSOA já mandou à mão para não
       * repetir em cima — é o argumento que já está escrito no
       * `FinancialEntries.chargeCount`, agora com o dado para cumpri-lo.
       */
      origin: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "regua"
      },
      /** Quem clicou, quando foi manual. Nulo na régua, e isso é o normal. */
      userId: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      /** `{"email":{"ok":true},"sms":{"ok":false,"motivo":"sem_saldo"}}` */
      results: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
      /**
       * Algum canal entregou?
       *
       * Derivado do `results`, gravado à parte de propósito: é o filtro mais
       * comum da tela e da API, e ler dentro do JSONB para filtrar custaria
       * uma varredura em vez de um índice.
       */
      delivered: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },
      /** A mensagem que saiu, como saiu. É o que a loja quer reler. */
      message: { type: DataTypes.TEXT, allowNull: true },
      /** Dias de atraso no instante do disparo — fotografia, não recalculável. */
      daysOverdue: { type: DataTypes.INTEGER, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    /*
     * A dedup consulta por (lançamento, etapa) e a tela por (empresa, data).
     * Sem estes, o job faria varredura a cada rodada — de 10 em 10 minutos,
     * para sempre.
     */
    await queryInterface.addIndex(
      "ChargeDispatches",
      ["financialEntryId", "stepOffsetDays"],
      { name: "charge_dispatches_entry_step" }
    );

    await queryInterface.addIndex(
      "ChargeDispatches",
      ["companyId", "createdAt"],
      { name: "charge_dispatches_company_created" }
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("ChargeDispatches");
  }
};
