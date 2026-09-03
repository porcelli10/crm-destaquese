import { QueryInterface, DataTypes } from "sequelize";

/**
 * Quem entra no rateio do atendimento novo, e com que peso.
 *
 * ## Uma linha por pessoa, e não um JSON em `Settings`
 *
 * `Settings` serve para configuração que se toca uma vez — os dois
 * interruptores desta função moram lá, e está certo. Isto é uma **lista** que
 * referencia usuários: com ids dentro de um JSON, quem sai da equipe deixa
 * para trás um número que não aponta para ninguém, e o sorteio escolheria um
 * fantasma. A FK com `CASCADE` resolve isso sem uma linha de código.
 *
 * Mesma decisão do `AutomationWebhooks`, que deixou de ser um campo de texto
 * pela mesma razão, e do `ChargeRuleSteps`.
 *
 * ## `weight` é RELATIVO, e não porcentagem
 *
 * Porcentagem obriga a somar 100 na tela, e a soma que não fecha vira um
 * estado inválido que alguém salva sem perceber — a mesma armadilha que a
 * roleta premiada já documenta. Pesos 5/3/2 e 50/30/20 dizem a mesma coisa; a
 * tela mostra o percentual calculado ao lado de cada linha, que é o que
 * responde "de cada dez leads, quantos vão para essa pessoa?".
 *
 * ## `assignedCount` é o que torna o rateio DETERMINÍSTICO
 *
 * Sorteio aleatório ponderado converge para o percentual no longo prazo e erra
 * feio no curto: medido em 2026-09-03, as empresas recebem de 12 a 66
 * atendimentos novos por DIA, e nesse volume um 50/30/20 aleatório entrega
 * dias inteiros em 7/2/1. Guardando quantos cada um já recebeu, a escolha é
 * sempre de quem está mais atrás da própria cota — ver
 * `helpers/distribuicaoPorPeso`.
 *
 * O contador é **zerado quando a composição da lista muda** (alguém entra, sai
 * ou tem o peso alterado). Sem isso, quem entrasse numa lista antiga receberia
 * TODOS os leads até alcançar os contadores dos veteranos.
 *
 * ## Não há `profile` na régua, e isso foi medido
 *
 * O reflexo é rular por `profile = 'user'`. Em 2026-09-03, de 31 empresas
 * ativas **só 4 têm alguém com esse perfil** — o padrão do model é `admin`, e
 * quase todo atendente da base está gravado assim. Filtrar por perfil deixaria
 * o rateio vazio em 27 empresas, sem nada dizendo por quê. Quem escolhe quem
 * recebe é o admin, na tela.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("TicketDistributionRules", {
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
      /*
       * CASCADE, nunca SET NULL: uma linha de rateio sem dono não descreve
       * mais nada, e um `userId` nulo sorteado atribuiria o atendimento a
       * ninguém — calado, porque o `UpdateTicketService` aceita nulo como "sem
       * dono". Quem sai da equipe sai do rateio, e os pesos dos outros
       * continuam valendo (eles são relativos entre si).
       */
      userId: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      /** Peso relativo. Ver acima o porquê de não ser porcentagem. */
      weight: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1
      },
      /*
       * Tirar alguém do rateio por uns dias (férias, afastamento) sem apagar a
       * linha e sem perder o peso que o admin calibrou. Apagar e recadastrar
       * também zeraria o contador de todo mundo, que é o oposto do que se quer
       * ao pausar UMA pessoa.
       */
      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      /** Quantos atendimentos esta pessoa já recebeu desde o último acerto. */
      assignedCount: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      },
      /** Só para a tela: "recebeu o último há 12 minutos". */
      lastAssignedAt: { type: DataTypes.DATE, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    /*
     * A mesma pessoa duas vezes na régua da mesma empresa daria a ela duas
     * cotas, e o percentual mostrado na tela mentiria. O serviço recusa antes,
     * com a frase na tela; o índice é a trava final — dois cliques simultâneos
     * em Salvar passariam os dois pela conferência.
     */
    await queryInterface.addIndex(
      "TicketDistributionRules",
      ["companyId", "userId"],
      { name: "ticket_distribution_company_user", unique: true }
    );

    /*
     * O sorteio lê a régua ATIVA da empresa a cada atendimento que nasce — de
     * 12 a 66 vezes por dia, por empresa.
     */
    await queryInterface.addIndex(
      "TicketDistributionRules",
      ["companyId", "active"],
      { name: "ticket_distribution_company_active" }
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("TicketDistributionRules");
  }
};
