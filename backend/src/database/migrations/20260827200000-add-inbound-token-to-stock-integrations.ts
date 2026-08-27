import { QueryInterface, DataTypes } from "sequelize";

/**
 * A terceira origem do estoque: um sistema de fora **empurra** o catálogo.
 *
 * ## Por que uma coluna nova, e não o `token` que já existe
 *
 * As duas credenciais apontam para lados opostos e confundi-las vazaria a
 * pior das duas:
 *
 * | Coluna | Direção | Quem emite | A tela pode mostrar? |
 * |---|---|---|---|
 * | `token` | o CRM chama o Minha Loja Conectada | o fornecedor | **nunca** |
 * | `inboundToken` | o PEDRINHO chama o CRM | **o CRM** | sim, tem de mostrar |
 *
 * O `token` do Minha Loja Conectada lê o cadastro inteiro da loja e emite nota
 * no sistema dela — por isso a regra de ele nunca sair pela API. O de entrada
 * é o contrário: ele **precisa** ser copiado para dentro do PEDRINHO, senão
 * não há como configurar o envio. Reaproveitar a mesma coluna obrigaria a
 * decidir "mostra ou não mostra" por `provider` em cada leitura, e a primeira
 * leitura que esquecesse do `if` publicaria a credencial do ERP.
 *
 * O índice único nele é o que faz a autenticação ser uma consulta só —
 * `WHERE inboundToken = ?` devolve empresa e configuração juntas, do mesmo
 * jeito que o `tokenAuth` resolve a conexão pelo token do WhatsApp.
 *
 * ## `baseUrl` deixa de ser obrigatório
 *
 * Quem empurra não tem endereço para o CRM chamar: o endereço é o **nosso**, e
 * quem o guarda é o outro lado. `allowNull: false` com string vazia por
 * enfeite mentiria sobre o que a linha significa.
 *
 * ## O único por empresa vira único por (empresa, origem)
 *
 * Até aqui o estoque tinha uma origem só, e o índice único em `companyId`
 * dizia isso. Agora a mesma empresa pode ter o Minha Loja Conectada e o
 * PEDRINHO configurados ao mesmo tempo — são linhas diferentes, com tokens e
 * históricos próprios. O que continua valendo é uma linha por origem: duas
 * credenciais do MESMO sistema fariam a última rodada mandar, e a divergência
 * apareceria como "o saldo muda sozinho".
 */
/*
 * ## Tudo numa transação — aqui isso não é preciosismo
 *
 * O `docker-entrypoint.sh` roda `sequelize db:migrate` no start do backend e
 * **engole o erro** ("A aplicação continuará funcionando com a estrutura atual
 * do banco"). Sem transação, uma falha no último passo deixaria a coluna e o
 * índice novo já criados, com a migration marcada como NÃO aplicada — e a
 * tentativa seguinte, no próximo start, morreria em "a coluna já existe",
 * também em silêncio. O banco ficaria meio migrado para sempre, e o sintoma
 * apareceria como erro de runtime numa tela de estoque.
 *
 * Com a transação, ou entra tudo ou não entra nada, e reiniciar o container é
 * uma nova tentativa limpa.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.transaction(async transaction => {
      await queryInterface.addColumn(
        "StockIntegrations",
        "inboundToken",
        {
          type: DataTypes.STRING,
          allowNull: true,
          unique: true
        },
        { transaction }
      );

      await queryInterface.changeColumn(
        "StockIntegrations",
        "baseUrl",
        {
          type: DataTypes.STRING,
          allowNull: true
        },
        { transaction }
      );

      /*
       * A ordem importa: o índice novo entra ANTES de o antigo sair. Se a
       * criação falhar (duplicata pré-existente), o banco fica com a garantia
       * antiga em vez de ficar sem nenhuma — e uma janela sem índice único é
       * exatamente quando duas linhas iguais entram.
       */
      await queryInterface.addIndex(
        "StockIntegrations",
        ["companyId", "provider"],
        {
          name: "stock_integrations_company_provider_idx",
          unique: true,
          transaction
        }
      );

      /*
       * A saída do índice antigo é LIMPEZA, e ela é CONSULTADA antes de ser
       * tentada — não envolvida num try/catch.
       *
       * No Postgres, statement que falha aborta a transação inteira: o
       * `catch` pegaria o erro, o código seguiria, e o COMMIT falharia
       * assim mesmo ("current transaction is aborted"). O try/catch daria a
       * impressão de tolerância e entregaria o oposto.
       *
       * Perguntar antes evita o statement que falharia. E a checagem faz falta
       * de verdade: o índice foi criado com este nome pela migration de
       * 2026-08-18, mas um banco restaurado de dump ou tocado à mão pode não
       * o ter.
       */
      // A tipagem do sequelize declara `object`; em runtime é a lista de
      // índices. O cast é sobre o tipo, não sobre o comportamento.
      const indices = (await queryInterface.showIndex("StockIntegrations", {
        transaction
      })) as unknown as any[];

      const antigo = indices.find(
        i => i.name === "stock_integrations_company_idx"
      );

      if (antigo) {
        await queryInterface.removeIndex(
          "StockIntegrations",
          "stock_integrations_company_idx",
          { transaction }
        );
      } else {
        /*
         * Sobrando com outro nome, ele exigiria `companyId` único e impediria
         * a segunda origem. O aviso é o que transforma "salvei o PEDRINHO e
         * deu erro" numa causa localizável — sem ele, o sintoma seria um erro
         * de chave duplicada numa tela que não fala de índice nenhum.
         */
        console.warn(
          "[migration 20260827200000] não achei 'stock_integrations_company_idx'. " +
            "Se houver outro índice único só em companyId, remova-o à mão: " +
            "enquanto ele existir, a empresa não consegue ter PEDRINHO e Minha " +
            "Loja Conectada ao mesmo tempo."
        );
      }
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.transaction(async transaction => {
      /*
       * O `baseUrl` NÃO volta a ser obrigatório aqui de propósito: se houver
       * linha de origem que empurra, ela tem `baseUrl` nulo e o `NOT NULL`
       * falharia no meio do rollback.
       *
       * A coluna sai PRIMEIRO, e é ela que carrega as linhas do PEDRINHO
       * embora — junto com elas, some o `companyId` repetido que impediria o
       * índice antigo de voltar. Na ordem inversa, o `addIndex` falharia em
       * qualquer empresa que tivesse as duas origens, e o rollback ficaria
       * impossível justamente onde ele seria mais necessário.
       */
      await queryInterface.bulkDelete(
        "StockIntegrations",
        { provider: "pedrinho" },
        { transaction }
      );

      await queryInterface.removeColumn(
        "StockIntegrations",
        "inboundToken",
        { transaction }
      );

      await queryInterface.addIndex("StockIntegrations", ["companyId"], {
        name: "stock_integrations_company_idx",
        unique: true,
        transaction
      });

      await queryInterface.removeIndex(
        "StockIntegrations",
        "stock_integrations_company_provider_idx",
        { transaction }
      );
    });
  }
};
