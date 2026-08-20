import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  AutoIncrement,
  ForeignKey,
  BelongsTo,
  DataType,
  Default,
  AllowNull
} from "sequelize-typescript";
import Contact from "./Contact";
import Company from "./Company";
import User from "./User";

/**
 * A ficha do cliente — a segunda memória, dividida entre o agente de IA e a
 * equipe. Uma linha por campo, e cada linha tem DONO:
 *
 *   pinned = false → o agente preencheu; ele pode reescrever
 *   pinned = true  → uma pessoa digitou no CRM; o agente lê e NUNCA escreve
 *
 * Ver a migration `20260820120000-create-contact-agent-fields` para o porquê de
 * não ser o `ContactCustomFields` que já existe.
 */
@Table({ tableName: "ContactAgentFields" })
class ContactAgentField extends Model<ContactAgentField> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @Column
  name: string;

  @AllowNull(true)
  @Column(DataType.TEXT)
  value: string;

  @Default(false)
  @Column
  pinned: boolean;

  @ForeignKey(() => Contact)
  @Column
  contactId: number;

  @BelongsTo(() => Contact)
  contact: Contact;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @ForeignKey(() => User)
  @AllowNull(true)
  @Column
  pinnedByUserId: number;

  @BelongsTo(() => User)
  pinnedBy: User;

  @AllowNull(true)
  @Column
  pinnedAt: Date;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default ContactAgentField;
