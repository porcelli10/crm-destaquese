import { QueryInterface, DataTypes } from "sequelize";

/**
 * O envio passa a ser por contato **e por canal**.
 *
 * Sem esta coluna não há onde registrar "o SMS saiu e o e-mail falhou": a
 * tabela guardava uma linha por (campanha, contato), com um `deliveredAt` só.
 * Numa campanha de três canais isso significa que o segundo canal a rodar
 * encontraria a linha do primeiro já entregue e **desistiria em silêncio** —
 * o `handlePrepareContact` desiste quando acha um envio com `deliveredAt`.
 *
 * O padrão é `whatsapp` porque é o que as campanhas antigas eram. Não há
 * nenhuma no banco (medido em 2026-09-01: zero linhas em `Campaigns`), então
 * o backfill é teórico — mas a coluna precisa de valor para o índice único
 * poder existir.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("CampaignShipping", "channel", {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: "whatsapp"
    });

    /*
     * Por que a FALHA precisa de lugar na linha, e nao so no log.
     *
     * `deliveredAt` sozinho nao distingue "ainda vai sair" de "tentou e nao
     * saiu". Com um canal so isso ja incomodava; com tres, a campanha
     * praticamente nunca chegaria a FINALIZADA — basta um e-mail invalido
     * numa lista de mil para o contador nunca fechar, e o motivo ficaria
     * enterrado no log do container, que some.
     *
     * Numa campanha de marketing esse motivo E o resultado: quantos numeros
     * estao descadastrados, quantos e-mails voltaram, quantos templates a
     * Meta recusou.
     */
    await queryInterface.addColumn("CampaignShipping", "failedAt", {
      type: DataTypes.DATE,
      allowNull: true
    });

    await queryInterface.addColumn("CampaignShipping", "failureReason", {
      type: DataTypes.TEXT,
      allowNull: true
    });

    /*
     * A trava de verdade contra o envio em dobro.
     *
     * O `findOrCreate` do preparo casa por (campanha, contato) e passaria a
     * casar por (campanha, contato, canal) — mas dois jobs do mesmo contato
     * chegando juntos passariam os dois pela busca. É a mesma razão de o
     * cupom da roleta ter índice único além do gerador.
     */
    await queryInterface.addIndex(
      "CampaignShipping",
      ["campaignId", "contactId", "channel"],
      { name: "campaign_shipping_campaign_contact_channel", unique: true }
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeIndex(
      "CampaignShipping",
      "campaign_shipping_campaign_contact_channel"
    );
    await queryInterface.removeColumn("CampaignShipping", "failureReason");
    await queryInterface.removeColumn("CampaignShipping", "failedAt");
    await queryInterface.removeColumn("CampaignShipping", "channel");
  }
};
