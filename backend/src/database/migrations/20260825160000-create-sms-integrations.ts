import { QueryInterface, DataTypes } from "sequelize";

/**
 * A conta de SMS **do próprio cliente**, conectada ao CRM.
 *
 * ## Por que existe: o dinheiro deixa de passar pela Destaque-se
 *
 * O módulo de SMS nasceu como **revenda** — a conta no provedor era uma só, a
 * da plataforma, e cada empresa comprava segmentos dentro do painel. Isso
 * obrigava a Destaque-se a receber dinheiro, custodiar saldo de terceiros,
 * conciliar pagamento e emitir nota sobre um passivo.
 *
 * Com a conta sendo do cliente, nada disso existe: ele contrata o provedor,
 * paga direto a ele, e o CRM só **envia** usando a credencial dele. A relação
 * financeira e a nota ficam entre o cliente e o provedor.
 *
 * ## Tabela própria, nunca em `Settings`
 *
 * `GET /settings` devolve tudo para qualquer usuário logado, e esta chave
 * **dispara SMS em nome do cliente** — e SMS custa dinheiro dele. Mesma razão
 * que já pôs o token do Minha Loja Conectada em `StockIntegrations` e o do
 * dataset da Meta em `MetaConversionConfigs`.
 *
 * A chave **nunca volta pela API**: a tela recebe só um booleano. Salvar com o
 * campo em branco mantém a que está guardada.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("SmsIntegrations", {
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
        allowNull: false,
        unique: true
      },
      /**
       * `comtele` hoje. A coluna existe desde já porque o seletor de provedor
       * é o desenho: em BYOA o provedor é relação comercial do CLIENTE, não
       * nossa, e cravar um só aqui obrigaria uma migration no dia em que a
       * primeira empresa chegasse com outro.
       */
      provider: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "comtele"
      },
      /** A credencial do cliente. Nunca sai por API. */
      apiKey: {
        type: DataTypes.TEXT,
        allowNull: false
      },
      /** Remetente alfanumérico, quando o provedor aceitar. */
      senderName: {
        type: DataTypes.STRING,
        allowNull: true
      },
      /**
       * Desligar sem apagar a chave: o admin pausa o envio sem ter de pedir a
       * credencial de novo ao cliente.
       */
      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      /**
       * O motivo da última falha, para a tela responder "está funcionando?"
       * sem ninguém abrir log de container — como `MetaConversionConfigs` e
       * `StockIntegrations` já fazem.
       */
      lastError: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      lastCheckedAt: {
        type: DataTypes.DATE,
        allowNull: true
      },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("SmsIntegrations");
  }
};
