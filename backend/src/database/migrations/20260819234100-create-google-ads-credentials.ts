import { QueryInterface, DataTypes } from "sequelize";

// A ligação com o Google Ads da empresa, para devolver a venda ao anúncio.
//
// Uma por empresa (índice único em `companyId`), como `GoogleCredentials` da
// Agenda e `StockIntegrations` do estoque.
//
// ## O refresh token NUNCA sai por API
//
// Mesma regra do `MetaCredential` e do `GoogleCredentials`: a tela recebe só
// `hasToken`. Um refresh token do Google Ads escreve conversões na conta de
// anúncios do cliente, e conversão falsa não se apaga — já entrou na
// otimização e passa a distorcer para quem o anúncio é mostrado.
//
// ## Tabela própria, nunca `Settings`
//
// `GET /settings` devolve tudo para qualquer usuário logado. É o mesmo motivo
// que colocou o token do Minha Loja Conectada e o do Gerenciador de Eventos da
// Meta em tabelas próprias.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("GoogleAdsCredentials", {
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
      refreshToken: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      // A conta de anúncios que recebe a conversão, só dígitos (o Google
      // mostra com hífen, "123-456-7890"; a API recusa o hífen).
      customerId: {
        type: DataTypes.STRING,
        allowNull: true
      },
      // A conta gerenciadora (MCC), quando a conta acima está dentro de uma.
      // Vai no cabeçalho `login-customer-id`. Sem ela, uma conta gerenciada
      // responde PERMISSION_DENIED mesmo com o token certo.
      loginCustomerId: {
        type: DataTypes.STRING,
        allowNull: true
      },
      // A ação de conversão que recebe o evento. Ela é criada no painel do
      // Google Ads como "Importar > Outras fontes de dados > Conversões
      // offline" — o CRM não a cria, porque a escolha de contar como
      // conversão principal ou secundária é de quem cuida da campanha.
      conversionActionId: {
        type: DataTypes.STRING,
        allowNull: true
      },
      conversionActionName: {
        type: DataTypes.STRING,
        allowNull: true
      },
      // Moeda do valor enviado. A conta de anúncios tem a dela, e mandar valor
      // em moeda diferente sem dizer qual faz o Google converter errado.
      currencyCode: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "BRL"
      },
      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      // Para a tela responder "está funcionando?" sem abrir log de container —
      // o mesmo par de `MetaConversionConfigs`.
      lastEventAt: {
        type: DataTypes.DATE,
        allowNull: true
      },
      lastError: {
        type: DataTypes.TEXT,
        allowNull: true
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

    await queryInterface.addIndex("GoogleAdsCredentials", ["companyId"], {
      unique: true,
      name: "google_ads_credentials_company_unique"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("GoogleAdsCredentials");
  }
};
