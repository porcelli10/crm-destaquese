import { QueryInterface, DataTypes } from "sequelize";

/**
 * O funil de mensagens: uma sequência NOMEADA, cadastrada uma vez e usada em
 * quantas colunas do Kanban a empresa quiser.
 *
 * ## Por que uma entidade própria, e não passos dentro da automação
 *
 * A ação `cadence` que já existia guardava os passos no JSON de
 * `KanbanAutomations.actions`. Funcionava, e tinha três defeitos que só
 * aparecem com uso:
 *
 * 1. **Não dá para reusar.** Medido em 2026-09-02: 8 empresas repetem as
 *    mesmas 3 automações digitadas à mão, uma coluna por vez. Um funil bom
 *    teria de ser remontado em cada coluna, e corrigir uma frase exigiria
 *    achar todas as cópias.
 * 2. **Um passo por canal.** `normalizarCanais` deduplica por canal, então
 *    "quatro mensagens no WhatsApp" era impossível de escrever.
 * 3. **Os passos viviam só nos jobs do Redis.** Redis reiniciado = etapas
 *    agendadas perdidas, sem uma linha em lugar nenhum dizendo que sumiram.
 *
 * `MessageFunnelRuns` resolve o (3) e é também o que permite PARAR o funil
 * inteiro no meio — ver a migration dele.
 *
 * ## A ação `cadence` foi aposentada, e não havia o que migrar
 *
 * Conferido antes: **zero** automações usavam `cadence` em produção (as 30
 * existentes são 27 `template`, 1 `sms`, 1 `notify`+`agent_pause` e 1
 * `assign_user`). Duas formas de escrever "sequência de mensagens" no mesmo
 * builder seria a divergência que este projeto evita em toda parte.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("MessageFunnels", {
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
      name: { type: DataTypes.STRING, allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      /**
       * Desligar sem apagar.
       *
       * Apagar zera o `funnelId` das execuções já feitas (a FK é SET NULL) e o
       * histórico deixa de saber qual funil mandou o quê. Pausar é o que se
       * quer na maior parte das vezes — mesma régua dos motivos de finalização
       * e das etapas da régua de cobrança.
       */
      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      /**
       * Parar quando o cliente responder.
       *
       * Nasce LIGADO, e o padrão é a decisão. Existe um caso real no
       * repositório do agente (Claudio/iC Store, 31/07) em que o follow-up
       * cutucou o cliente três vezes por cima do atendente. Uma sequência
       * agendada não sabe o que aconteceu depois que foi agendada, e o que
       * costuma acontecer é alguém responder.
       */
      stopOnReply: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addIndex("MessageFunnels", ["companyId", "name"], {
      unique: true,
      name: "message_funnels_company_name"
    });

    await queryInterface.createTable("MessageFunnelSteps", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      funnelId: {
        type: DataTypes.INTEGER,
        references: { model: "MessageFunnels", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      /** A ordem na tela. Ver o índice único no fim. */
      position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      /** `whatsapp` | `sms` | `email` — a mesma lista de `canaisDaCampanha`. */
      channel: { type: DataTypes.STRING, allowNull: false },
      /**
       * Minutos contados do INÍCIO do funil, não do passo anterior.
       *
       * É o que a campanha multicanal já faz (`CampaignChannels.delayMinutes`)
       * e é o que permite enfileirar todos os passos de uma vez, cada um com o
       * próprio `delay`. Relativo ao anterior obrigaria a agendar o passo N+1
       * só depois de o N sair — e um passo que falha travaria o resto da
       * sequência para sempre.
       */
      delayMinutes: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      },
      body: { type: DataTypes.TEXT, allowNull: true },
      /** Só o e-mail usa. */
      subject: { type: DataTypes.STRING, allowNull: true },
      /**
       * Template aprovado, para o WhatsApp.
       *
       * Continua existindo mesmo com a regra de PARAR fora da janela: quem
       * escolhe template está dizendo "este passo sai de qualquer jeito", e aí
       * a janela não decide nada. Ver `DispararPassoDoFunilService`.
       */
      templateName: { type: DataTypes.STRING, allowNull: true },
      templateLanguage: { type: DataTypes.STRING, allowNull: true },
      /**
       * A imagem ou o áudio deste passo.
       *
       * **SET NULL, nunca CASCADE.** Apagar um arquivo da biblioteca não pode
       * apagar o passo: o funil continua fazendo sentido com o texto, e o
       * passo mudo é visível na tela — um passo que some não é.
       */
      mediaId: {
        type: DataTypes.INTEGER,
        references: { model: "MediaAssets", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    /*
     * Duas etapas na mesma posição deixariam a ordem da tela dependendo do
     * plano de execução do Postgres — a lista mudaria de ordem sozinha entre
     * um F5 e outro. Mesma trava do prazo repetido na régua de cobrança.
     */
    await queryInterface.addIndex(
      "MessageFunnelSteps",
      ["funnelId", "position"],
      { unique: true, name: "message_funnel_steps_position" }
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("MessageFunnelSteps");
    await queryInterface.dropTable("MessageFunnels");
  }
};
