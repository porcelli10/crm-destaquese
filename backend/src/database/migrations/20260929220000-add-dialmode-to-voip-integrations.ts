import { QueryInterface, DataTypes } from "sequelize";

/**
 * Como o botão "Ligar agora" liga (2026-09-29).
 *
 * - `softphone`: o CRM registra a ligação e manda o número para o softphone
 *   do PC do atendente (MicroSIP), pelo link `sip:`. Quem disca é o
 *   computador, pela linha da loja — o provedor só aparece depois, no
 *   relatório (CDR), de onde o job tira atendida/duração/gravação.
 * - `api`: o click2call do provedor toca primeiro o ramal/celular do
 *   atendente e depois chama o cliente.
 *
 * O padrão é `softphone` porque o click2call da Digital Vox responde "OK" e
 * não origina a chamada (em aberto com o provedor), e discar pelo MicroSIP
 * funciona.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("VoipIntegrations", "dialMode", {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: "softphone"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("VoipIntegrations", "dialMode");
  }
};
