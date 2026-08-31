import { QueryInterface, DataTypes } from "sequelize";

/**
 * A conta de e-mail **do próprio cliente**, conectada ao CRM.
 *
 * ## A decisão é a mesma do SMS, e por motivos que não são só de simetria
 *
 * Em 2026-08-25 o SMS deixou de ser revenda porque custodiar saldo de
 * terceiros obriga a Destaque-se a receber dinheiro, conciliar pagamento e
 * emitir nota sobre um passivo. O e-mail carrega esse argumento e mais um, que
 * é **maior**: reputação de envio é por DOMÍNIO.
 *
 * Com um SMTP único da plataforma, uma loja marcada como spam derruba a
 * entrega de cobrança de todas as outras 30 — e o estrago não aparece como
 * erro: a mensagem é aceita pelo servidor e some na caixa de spam do
 * destinatário. Com a conta do cliente, quem dispara demais responde sozinho
 * por isso.
 *
 * O segundo ganho é o remetente. Uma cobrança que chega de
 * `financeiro@lojadocliente.com.br` é aberta; a mesma vinda de
 * `naoresponda@destaqueseagora.com.br` parece golpe, e o cliente da loja não
 * tem como saber que não é.
 *
 * ## Tabela própria, nunca em `Settings`
 *
 * `GET /settings` devolve tudo para qualquer usuário logado, e aqui mora uma
 * **senha de e-mail** — que costuma ser a senha da caixa inteira, não um token
 * escopado. Mesma razão que já pôs a chave do SMS em `SmsIntegrations` e o
 * token do Minha Loja Conectada em `StockIntegrations`.
 *
 * A senha **nunca volta pela API**: a tela recebe só um booleano. Salvar com o
 * campo em branco mantém a que está guardada.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("EmailIntegrations", {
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
       * `smtp` hoje. A coluna existe desde já pela mesma razão do provedor de
       * SMS: em BYOA o fornecedor é relação comercial do CLIENTE, e cravar um
       * só obrigaria uma migration no dia em que a primeira loja chegar com
       * Resend, SendGrid ou Amazon SES.
       */
      provider: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "smtp"
      },
      host: { type: DataTypes.STRING, allowNull: true },
      /**
       * 465 com TLS direto, 587 com STARTTLS. É a confusão mais comum de quem
       * configura SMTP à mão, e por isso `secure` é coluna e não deduzido da
       * porta: provedor com porta fora do padrão existe, e adivinhar produziria
       * um erro de handshake que não diz o que fazer.
       */
      port: { type: DataTypes.INTEGER, allowNull: true },
      secure: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },
      username: { type: DataTypes.STRING, allowNull: true },
      /** A credencial do cliente. Nunca sai por API. */
      password: { type: DataTypes.TEXT, allowNull: true },
      /**
       * O endereço que aparece no "De:". É separado do `username` de propósito
       * — em conta Google Workspace com alias, e em qualquer provedor de API,
       * quem autentica e quem assina são endereços diferentes.
       */
      fromEmail: { type: DataTypes.STRING, allowNull: true },
      /** "Ótica Ipês — Financeiro". Sem ele o cliente vê só o endereço cru. */
      fromName: { type: DataTypes.STRING, allowNull: true },
      /**
       * Para onde vai a resposta do cliente.
       *
       * Sem isto, "responder" volta para a caixa de disparo, que muitas lojas
       * não leem — e uma resposta de cobrança ("já paguei, segue o
       * comprovante") perdida é exatamente o pior que pode acontecer neste
       * fluxo.
       */
      replyTo: { type: DataTypes.STRING, allowNull: true },
      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      lastError: { type: DataTypes.TEXT, allowNull: true },
      lastCheckedAt: { type: DataTypes.DATE, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("EmailIntegrations");
  }
};
