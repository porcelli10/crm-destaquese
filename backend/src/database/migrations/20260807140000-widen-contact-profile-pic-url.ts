import { QueryInterface, DataTypes } from "sequelize";

/**
 * `Contacts.profilePicUrl` era `VARCHAR(255)`, e a URL da foto de perfil do
 * Instagram tem **527 caracteres** — medido em produção em 2026-08-07.
 *
 * O efeito era silencioso e caro: a primeira DM de um contato novo derrubava o
 * `CreateOrUpdateContactService` com `value too long for type character
 * varying(255)`, antes de criar contato, ticket e mensagem. Como o webhook já
 * respondeu 200 à Meta, ela não reenvia — **a mensagem do cliente se perdia**,
 * deixando só uma linha de ERROR no log.
 *
 * As URLs do CDN da Meta são assinadas (`?stp=...&_nc_ohc=...&oh=...&oe=...`),
 * e é a assinatura que as faz passar de 500 chars. Não há versão curta.
 *
 * TEXT, e não um VARCHAR maior: em Postgres os dois têm o mesmo formato em
 * disco, `varchar(n) → text` não reescreve a tabela, e cravar um novo teto
 * apenas adiaria o mesmo bug para a próxima URL mais longa.
 */
module.exports = {
  up: (queryInterface: QueryInterface) =>
    queryInterface.changeColumn("Contacts", "profilePicUrl", {
      type: DataTypes.TEXT,
      allowNull: true
    }),

  down: (queryInterface: QueryInterface) =>
    queryInterface.changeColumn("Contacts", "profilePicUrl", {
      type: DataTypes.STRING,
      allowNull: true
    })
};
