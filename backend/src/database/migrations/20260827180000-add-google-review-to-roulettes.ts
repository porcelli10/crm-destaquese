import { QueryInterface, DataTypes } from "sequelize";

// O passo de avaliação do Google, antes do cadastro da roleta.
//
// Ligado, o cliente vê primeiro um convite para avaliar a loja no Google; o
// clique abre o perfil numa aba nova e libera o formulário no mesmo gesto.
// Desligado, ele cai direto no cadastro, como sempre foi.
//
// **As duas colunas andam juntas, e é o SERVIÇO que exige isso.** O
// interruptor sozinho poria na frente do cadastro um botão que não vai a lugar
// nenhum — e, como o formulário fica atrás dele, a campanha pararia de receber
// lead sem nada dizendo por quê, com o cartaz já na parede.
//
// `googleReviewEnabled` nasce FALSE: a roleta que já estiver no ar não pode
// ganhar um passo a mais entre o QR e o cadastro por causa de um deploy.
//
// A URL é TEXT e não `varchar(n)`: o formato varia (medido em produção,
// `g.page/r/<id>/review` e `search.google.com/local/writereview?placeid=…`, e
// este último passa de 150 caracteres), em Postgres os dois têm o mesmo
// formato em disco, e um teto novo só adiaria a mesma quebra —
// a lição do `Contacts.profilePicUrl`, que estourou `varchar(255)` com a foto
// de perfil do Instagram.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Roulettes", "googleReviewEnabled", {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    });

    await queryInterface.addColumn("Roulettes", "googleReviewUrl", {
      type: DataTypes.TEXT,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Roulettes", "googleReviewUrl");
    await queryInterface.removeColumn("Roulettes", "googleReviewEnabled");
  }
};
