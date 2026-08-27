import { QueryInterface, DataTypes } from "sequelize";

// A roleta premiada: o cliente escaneia um QR no balcão, se cadastra, gira e
// ganha um brinde, desconto ou cupom. O dado vira lead no CRM.
//
// UMA ROLETA É UMA CAMPANHA, não uma configuração da empresa. A mesma loja
// costuma ter mais de uma ao mesmo tempo — a do balcão, a da sacola do
// delivery, a do Instagram —, e cada uma quer prêmio, coluna de funil e
// período próprios. Guardar isso em `Settings` daria uma só por empresa, e
// desligar a do balcão desligaria as três.
//
// O `token` é o que vai dentro do QR CODE impresso. Ele identifica a CAMPANHA,
// não a empresa: revogar a roleta da sacola não derruba a do balcão, e um
// cartaz antigo circulando não continua alimentando a campanha nova.
//
// **Não reaproveita a `leadOriginPublicKey`**, que seria o caminho óbvio por já
// existir. Aquela chave é por EMPRESA e o comentário dela é explícito sobre o
// tamanho do estrago que ela permite: gravar um clique que expira em 30 dias.
// Esta página CRIA CONTATO E CARD NO FUNIL — privilégio maior, e que precisa
// poder ser cortado campanha a campanha.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("Roulettes", {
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
      // Nome interno, o que aparece na lista do painel ("Balcão da loja",
      // "Sacola do delivery"). O que o cliente lê na página é o `title`.
      name: { type: DataTypes.STRING, allowNull: false },

      // O que vai no QR code. 32 hexadecimais = 128 bits, como o token da O.S.
      // pública: não enumerável. Único no sistema inteiro, e não por empresa —
      // é ele sozinho que resolve a campanha na rota pública.
      token: { type: DataTypes.STRING, allowNull: false, unique: true },

      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },

      // A coluna do Kanban em que o lead nasce. SET NULL porque apagar uma
      // coluna não pode destruir a campanha: sem ela o lead ainda entra como
      // contato e como card, só cai na raia padrão do quadro.
      tagId: {
        type: DataTypes.INTEGER,
        references: { model: "Tags", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },

      // Por qual número o cliente resgata. É o `wa.me` do botão "Resgatar no
      // WhatsApp" e a conexão em que o atendimento nasce.
      //
      // Importa porque a empresa 21 (Ritech) tem duas conexões, Varejo e
      // Atacado: mandar o cupom do balcão do varejo para o número do atacado
      // abriria a conversa no lugar errado. Nulo = a conexão padrão da empresa.
      whatsappId: {
        type: DataTypes.INTEGER,
        references: { model: "Whatsapps", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },

      // O número que o botão "Resgatar no WhatsApp" abre, com DDI e sem
      // pontuação (5511999998888).
      //
      // Fica AQUI e não é lido da conexão porque **a conexão não guarda número
      // nenhum**: no canal oficial existe só o `officialPhoneNumberId` da Meta,
      // e o número real sai de uma consulta à Graph API — que esta rota, que é
      // pública e fica no caminho do cliente esperando a roda girar, não pode
      // pagar.
      //
      // E é decisão de negócio: a loja pode querer o resgate num número de
      // atendimento diferente do que recebe os pedidos. Vazio = a tela mostra
      // só o código, sem botão.
      redeemPhone: { type: DataTypes.STRING, allowNull: true },

      // Os textos da página pública.
      title: { type: DataTypes.STRING, allowNull: false },
      subtitle: { type: DataTypes.TEXT, allowNull: true },

      // O texto do consentimento, embaixo do formulário. É a base legal da
      // LGPD para usar o telefone em remarketing depois, e por isso é EDITÁVEL
      // pela loja: quem responde pelo dado é ela, não a Destaque-se.
      consentText: { type: DataTypes.TEXT, allowNull: true },

      // A frase que o botão "Resgatar no WhatsApp" já deixa escrita para o
      // cliente enviar. `{{cupom}}` e `{{premio}}` são trocados no envio.
      //
      // Ela é também o MARCADOR DE ORIGEM: o detector que já existe
      // (`LeadOriginRules`) reconhece frases repetidas na primeira mensagem e
      // atribui a campanha sozinho — de graça, sem código novo.
      whatsappMessage: { type: DataTypes.TEXT, allowNull: true },

      // Só a cor de acento da página. O resto do visual é fixo: dar à loja um
      // editor de tema inteiro produz página feia e suporte infinito.
      primaryColor: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "#682EE3"
      },

      // Pedir e-mail no formulário.
      //
      // Medido em 2026-08-27: **0 dos 93.697 contatos** têm e-mail preenchido —
      // a coluna existe desde sempre e nunca foi usada, e o CRM não envia
      // e-mail em lugar nenhum. Este campo é a primeira coisa a alimentá-la, e
      // serve para exportar/remarketing FORA daqui. Fica ligado por padrão
      // porque foi pedido, e desligável porque cada campo a mais no balcão
      // custa cadastro.
      requireEmail: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },

      // Quantas horas até a mesma pessoa poder girar de novo.
      //
      // NULO = uma vez só, para sempre. É o padrão, decidido pelo Fabio em
      // 2026-08-27: é o mais simples de explicar no balcão e o que menos sangra
      // brinde. O campo existe para a padaria que quer o cliente voltando todo
      // dia — 24 ali resolve, sem mexer em código.
      cooldownHours: { type: DataTypes.INTEGER, allowNull: true },

      // Validade do cupom, em dias, a partir do giro. Nulo = não vence.
      couponValidityDays: { type: DataTypes.INTEGER, allowNull: true },

      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addIndex("Roulettes", ["companyId"]);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("Roulettes");
  }
};
