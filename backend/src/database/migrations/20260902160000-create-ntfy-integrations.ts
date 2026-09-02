import { QueryInterface, DataTypes } from "sequelize";

/**
 * O ntfy da empresa: para onde vai o número do lead quando alguém quer ligar.
 *
 * ## Um tópico por EMPRESA, e a empresa inteira recebe
 *
 * Decisão do Fabio em 2026-09-02. A alternativa era um tópico por usuário — o
 * número cairia só no celular de quem clicou —, e ela foi descartada: exige
 * que cada atendente configure o dele antes de o botão servir para alguma
 * coisa, e aqui a operação é pequena.
 *
 * O preço, e ele é real: **todo mundo da empresa recebe todo clique.** Numa
 * equipe grande isso vira ruído, e ruído que aparece sempre se aprende a
 * ignorar. Se um dia incomodar, o caminho é uma coluna `userId` nullable aqui
 * (nula = o tópico da empresa), não uma segunda tabela.
 *
 * ## O token fica em tabela própria, nunca em `Settings`
 *
 * `GET /settings` devolve tudo para qualquer usuário logado — foi assim que a
 * URL do webhook de automação, com o `?secret=` dentro, vazou para qualquer
 * atendente. Aqui o token dá o direito de publicar no tópico da empresa, isto
 * é, de mandar notificação em nome dela para todos os celulares inscritos.
 *
 * ## E o TÓPICO também é segredo, quando o servidor é o ntfy.sh público
 *
 * Lá o nome do tópico **é a senha**: quem o souber assina e passa a ler todo
 * número que a loja despachar. Por isso a tela gera um tópico aleatório em vez
 * de deixar alguém digitar "destaquese" — e por isso o tópico, como o token,
 * só volta por API para admin.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("NtfyIntegrations", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      /** Uma por empresa — o índice único é o que garante. */
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false,
        unique: true
      },
      /**
       * O servidor. Nasce no `https://ntfy.sh` público porque é o que
       * funciona sem infra nenhuma; trocar para um ntfy próprio é mudar esta
       * coluna, sem uma linha de código alterada.
       */
      serverUrl: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "https://ntfy.sh"
      },
      topic: { type: DataTypes.STRING, allowNull: false },
      /**
       * Opcional: o ntfy.sh público aceita publicar em tópico aberto sem
       * token. Num servidor próprio com autenticação, ele é obrigatório — e é
       * por isso que a coluna aceita nulo em vez de a tela exigir sempre.
       */
      token: { type: DataTypes.TEXT, allowNull: true },
      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      /** O diagnóstico do último "Testar", para a tela responder sem log. */
      lastError: { type: DataTypes.TEXT, allowNull: true },
      lastCheckedAt: { type: DataTypes.DATE, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("NtfyIntegrations");
  }
};
