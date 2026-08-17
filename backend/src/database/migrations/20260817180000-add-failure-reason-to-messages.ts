import { QueryInterface, DataTypes } from "sequelize";

/**
 * Por que a mensagem não foi entregue.
 *
 * O `ack 0` já dizia *que* falhou; ele não diz *por quê*, e a diferença
 * importa: janela de 24h fechada, número que não tem WhatsApp e template
 * pausado exigem três reações diferentes do atendente. O motivo vinha nos
 * `statuses[].errors[]` do webhook e era jogado fora — nem no log ficava.
 *
 * TEXT e não `varchar(n)`: o `error_data.details` da Meta é uma frase inteira,
 * e um teto novo só adiaria a mesma quebra da `Contacts.profilePicUrl` (ver
 * `20260807140000-widen-contact-profile-pic-url`). Em Postgres os dois têm o
 * mesmo formato em disco.
 *
 * **Nulo é o normal**: mensagem que não falhou não tem motivo, e as que
 * falharam antes de 2026-08-17 não têm como recuperá-lo — a Meta não reenvia
 * status antigo. Preencher qualquer coisa nelas seria inventar histórico, o
 * mesmo critério do `origin`.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Messages", "failureReason", {
      type: DataTypes.TEXT,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Messages", "failureReason");
  }
};
