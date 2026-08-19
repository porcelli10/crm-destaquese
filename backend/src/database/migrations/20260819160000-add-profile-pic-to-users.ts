import { QueryInterface, DataTypes } from "sequelize";

/**
 * Foto do atendente.
 *
 * Guarda **só o nome do arquivo**, como `Messages.mediaUrl` — quem monta a URL
 * é o getter do model (`${BACKEND_URL}/public/<arquivo>`). Gravar a URL pronta
 * amarraria a linha ao host: trocar o domínio do backend quebraria a foto de
 * todo mundo de uma vez, e a segunda VPS (que serve o mesmo banco restaurado)
 * apontaria para o host errado.
 *
 * TEXT e não VARCHAR(n) pelo mesmo motivo do `Contacts.profilePicUrl`: em
 * Postgres os dois têm o mesmo formato em disco e um teto novo só adiaria o
 * bug. O nome aqui é curto (`avatar-<id>-<ts>.jpg`), mas o campo não custa
 * nada a mais por ser TEXT.
 *
 * Nulo = sem foto, e é o estado normal. A tela desenha as iniciais nesse caso
 * — nunca uma foto genérica, que faria todo mundo parecer a mesma pessoa.
 */
module.exports = {
  up: (queryInterface: QueryInterface) =>
    queryInterface.addColumn("Users", "profilePicUrl", {
      type: DataTypes.TEXT,
      allowNull: true,
      defaultValue: null
    }),

  down: (queryInterface: QueryInterface) =>
    queryInterface.removeColumn("Users", "profilePicUrl")
};
