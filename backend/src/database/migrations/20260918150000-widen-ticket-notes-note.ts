import { QueryInterface, DataTypes } from "sequelize";

/**
 * `TicketNotes.note` era `VARCHAR(255)`.
 *
 * Em 2026-09-18 as notas passaram a ser escritas DENTRO do card do Kanban —
 * o histórico das tentativas de contato com o cliente ("liguei 14h, caixa
 * postal; pediu para retornar amanhã à tarde, quer o orçamento por escrito").
 * Uma anotação dessas passa de 255 caracteres com facilidade, e o estouro
 * seria um 500 na cara de quem acabou de digitar, com o texto perdido.
 *
 * TEXT, e não um VARCHAR maior: em Postgres os dois têm o mesmo formato em
 * disco, `varchar(n) → text` não reescreve a tabela, e um teto novo só
 * adiaria o mesmo problema. Mesma decisão de `Contacts.profilePicUrl`.
 */
module.exports = {
  up: (queryInterface: QueryInterface) =>
    queryInterface.changeColumn("TicketNotes", "note", {
      type: DataTypes.TEXT,
      allowNull: false
    }),

  down: (queryInterface: QueryInterface) =>
    queryInterface.changeColumn("TicketNotes", "note", {
      type: DataTypes.STRING,
      allowNull: false
    })
};
