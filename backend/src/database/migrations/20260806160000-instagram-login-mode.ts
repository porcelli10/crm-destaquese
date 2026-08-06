import { QueryInterface, DataTypes } from "sequelize";

/**
 * Instagram Direct passa a usar a **Instagram API com Instagram Login**, no
 * lugar da variante com Facebook Login. O token agora é da própria conta do
 * Instagram, emitido em `graph.instagram.com`, e não existe mais Página do
 * Facebook no caminho.
 *
 * Três consequências no banco:
 *
 * 1. `instagramPageId` perde o sentido e sai. Deixá-la seria um convite ao
 *    engano: quem lesse o model concluiria que ainda passamos por Página, e o
 *    valor gravado ali não serviria para nada.
 * 2. O token **expira em 60 dias**. Sem a validade guardada, o job de renovação
 *    não teria como saber o que está perto de vencer — e a conexão morreria
 *    sozinha dois meses depois de criada, longe de quem clicou em conectar.
 * 3. `instagramAppScopedId` entra como segunda chave de busca do webhook. A
 *    Meta devolve DOIS ids para a mesma conta (`user_id`, que é o da rota de
 *    envio, e `id`, app-scoped), e a documentação não é consistente sobre qual
 *    deles aparece em `entry.id`. Guardar os dois custa uma coluna; errar o
 *    palpite custa "conectou e não chega nada", que é a falha mais cara desse
 *    canal porque só aparece quando um cliente escreve.
 *
 * O canal nunca foi ao ar, então não há linha a migrar. Se houvesse, ela
 * precisaria reconectar de qualquer jeito: um Page token não é aceito pela
 * `graph.instagram.com`.
 */

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Whatsapps", "instagramAppScopedId", {
      type: DataTypes.STRING,
      allowNull: true
    });

    await queryInterface.addColumn("Whatsapps", "instagramTokenExpiresAt", {
      type: DataTypes.DATE,
      allowNull: true
    });

    await queryInterface.removeColumn("Whatsapps", "instagramPageId");
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Whatsapps", "instagramPageId", {
      type: DataTypes.STRING,
      allowNull: true
    });

    await queryInterface.removeColumn("Whatsapps", "instagramTokenExpiresAt");
    await queryInterface.removeColumn("Whatsapps", "instagramAppScopedId");
  }
};
