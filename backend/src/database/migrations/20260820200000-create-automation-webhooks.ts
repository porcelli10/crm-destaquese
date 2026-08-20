import { QueryInterface, DataTypes } from "sequelize";

// Os webhooks de automação (IA) — um por linha, e cada um podendo valer para
// UMA conexão ou para todas.
//
// Antes eram um campo de texto por empresa (`Settings.automationWebhookUrl`),
// e isso não expressava o caso que motivou a mudança: um cliente com DUAS
// conexões e dois agentes. Os eventos que pausam e retomam a IA
// (ticket.accepted/assigned/returned/closed) saíam de um endereço único, então
// só um dos dois agentes era pausado — ou, mandando para os dois, o agente
// errado pausava um contato que não é dele.
//
// `whatsappId` NULO = vale para todas as conexões, que é exatamente o
// comportamento antigo. É por isso que a migração abaixo consegue trazer o
// campo velho sem mudar nada para ninguém.
//
// ## `whatsappId` é CASCADE, nunca SET NULL
//
// Apagar uma conexão tem de apagar os webhooks dela. Com `SET NULL`, a linha
// específica de uma conexão viraria uma linha GLOBAL — e o agente daquele
// número passaria a receber, calado, os eventos de todas as outras conexões da
// empresa. O default confortável seria o errado aqui.

const CHAVE_ANTIGA = "automationWebhookUrl";

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("AutomationWebhooks", {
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
      // Nulo = todas as conexões. Ver o comentário acima sobre o CASCADE.
      whatsappId: {
        type: DataTypes.INTEGER,
        references: { model: "Whatsapps", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: true
      },
      // TEXT porque a URL do agente carrega o `?secret=` e passa de 100
      // caracteres com folga — e `varchar(255)` já custou a mensagem de um
      // cliente uma vez (a foto de perfil do Instagram, em 2026-08-07).
      url: {
        type: DataTypes.TEXT,
        allowNull: false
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

    await queryInterface.addIndex("AutomationWebhooks", ["companyId"]);

    // Traz o que já estava configurado. O campo antigo aceitava vários
    // endereços separados por espaço em branco (desde 2026-08-20 de manhã),
    // então cada pedaço que pareça URL vira uma linha GLOBAL — que é o
    // comportamento que aquelas empresas já tinham.
    //
    // `regexp_split_to_table` e não uma leitura em JavaScript: são 16 linhas e
    // o banco resolve numa consulta. O filtro `LIKE 'http%'` descarta lixo
    // colado junto sem inventar nada.
    await queryInterface.sequelize.query(`
      INSERT INTO "AutomationWebhooks" ("companyId", "whatsappId", "url", "createdAt", "updatedAt")
      SELECT s."companyId", NULL, pedaco, NOW(), NOW()
      FROM "Settings" s,
           LATERAL regexp_split_to_table(s.value, '\\s+') AS pedaco
      WHERE s.key = '${CHAVE_ANTIGA}'
        AND pedaco LIKE 'http%'
    `);

    // O campo antigo sai de cena. Deixá-lo no banco criaria duas fontes para a
    // mesma resposta, e a segunda envelheceria em silêncio: alguém editaria o
    // valor velho por alguma tela antiga e ficaria esperando um efeito que não
    // vem. O `down` devolve.
    await queryInterface.sequelize.query(
      `DELETE FROM "Settings" WHERE key = '${CHAVE_ANTIGA}'`
    );
  },

  down: async (queryInterface: QueryInterface) => {
    // Devolve as linhas GLOBAIS ao formato antigo (uma URL por linha). As
    // específicas de conexão não têm como voltar — o campo antigo não sabia
    // falar de conexão —, então elas viram globais, que é o mais próximo do
    // que o código antigo faria.
    await queryInterface.sequelize.query(`
      INSERT INTO "Settings" ("companyId", "key", "value", "createdAt", "updatedAt")
      SELECT "companyId", '${CHAVE_ANTIGA}', string_agg(url, E'\\n'), NOW(), NOW()
      FROM "AutomationWebhooks"
      GROUP BY "companyId"
    `);

    await queryInterface.dropTable("AutomationWebhooks");
  }
};
