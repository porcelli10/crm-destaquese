import { QueryInterface, DataTypes } from "sequelize";

/**
 * As etapas da régua de cobrança, por empresa.
 *
 * ## Uma linha por etapa, e não um JSON em `Settings`
 *
 * `Settings` serve para configuração que se toca uma vez — o texto da
 * cobrança mora lá, e está certo. Isto é uma **lista ordenada** que a tela
 * edita item a item, e que o job percorre e junta com `ChargeDispatches`.
 * Guardar lista em JSON obrigaria a ler, parsear e reescrever o objeto inteiro
 * a cada gravação, e tiraria a possibilidade de a FK do disparo apontar para a
 * etapa. Mesma decisão do `AutomationWebhooks`, que deixou de ser um campo de
 * texto pela mesma razão.
 *
 * ## `offsetDays` é relativo ao VENCIMENTO, e o sinal é o desenho
 *
 * | valor | quando dispara |
 * |---|---|
 * | `-3` | 3 dias ANTES de vencer — lembrete |
 * | `0` | no dia do vencimento |
 * | `7` | 7 dias DEPOIS — cobrança de atraso |
 *
 * Um campo só, com sinal, em vez de `quando` + `dias`: dois campos permitem
 * gravar "antes, -3", que é uma contradição que alguém precisaria interpretar
 * — e interpretar errado manda a cobrança no dia errado, calada.
 *
 * ## Os canais são por ETAPA
 *
 * Decisão de 2026-08-31. Um lembrete de D-3 educado sai só por e-mail (que não
 * custa nada); a cobrança de D+15 sai pelos três. Canais fixos para a régua
 * inteira obrigariam a escolher entre gastar demais no lembrete ou alcançar de
 * menos na cobrança velha.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("ChargeRuleSteps", {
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
      /** Aparece na tela e no histórico: "Lembrete 3 dias antes". */
      name: { type: DataTypes.STRING, allowNull: false },
      /** Negativo = antes do vencimento; positivo = depois. Ver acima. */
      offsetDays: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      },
      /**
       * Ligar e desligar UMA etapa sem apagá-la.
       *
       * Apagar perderia a associação com os disparos já feitos (a FK é SET
       * NULL) e o histórico deixaria de saber qual etapa mandou o quê. Pausar
       * é o que a loja quer na maior parte das vezes.
       */
      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      /**
       * Os canais desta etapa, na forma `{email, whatsapp, sms}`.
       *
       * JSONB e não três colunas booleanas: um canal novo (Telegram, push)
       * seria uma migration em vez de um valor, e a régua já nasce sabendo que
       * a lista de canais cresce.
       */
      channels: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: { email: true, whatsapp: true, sms: false }
      },
      /**
       * Cascata: para no primeiro canal que entregar.
       *
       * Por etapa, porque a decisão muda com a etapa: no lembrete gentil vale
       * economizar, na cobrança de 30 dias a loja costuma querer os três.
       */
      cascade: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      /**
       * Texto próprio desta etapa. Vazio = o modelo da empresa
       * (`Settings.financeChargeMessage`).
       *
       * É o que permite a régua soar diferente no lembrete e na cobrança
       * vencida sem obrigar a loja a escrever quatro textos para começar a
       * usar.
       */
      message: { type: DataTypes.TEXT, allowNull: true },
      /**
       * O template aprovado na Meta, para quando a janela de 24h estiver
       * fechada — que é **quase sempre**, e por construção.
       *
       * Cobrança é a loja falando primeiro com quem não escreveu; nas 21
       * conexões da base, todas `official`, isso significa janela fechada e
       * template obrigatório. Sem nome de template aqui, a etapa só alcança
       * quem por acaso escreveu nas últimas 24h — e a tela diz isso, em vez de
       * deixar a loja descobrir pelo relatório vazio.
       */
      templateName: { type: DataTypes.STRING, allowNull: true },
      templateLanguage: {
        type: DataTypes.STRING,
        allowNull: true,
        defaultValue: "pt_BR"
      },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addIndex("ChargeRuleSteps", ["companyId", "active"], {
      name: "charge_rule_steps_company_active"
    });

    /*
     * Duas etapas no mesmo dia seriam duas cobranças no mesmo dia para o mesmo
     * cliente — a reclamação mais previsível deste módulo. O índice é a trava
     * final; o serviço recusa antes, com a frase na tela.
     */
    await queryInterface.addIndex("ChargeRuleSteps", ["companyId", "offsetDays"], {
      name: "charge_rule_steps_company_offset",
      unique: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("ChargeRuleSteps");
  }
};
