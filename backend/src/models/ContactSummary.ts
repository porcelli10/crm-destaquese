import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  ForeignKey,
  BelongsTo,
  AutoIncrement,
  DataType,
  Default
} from "sequelize-typescript";

import Company from "./Company";
import Contact from "./Contact";
import Ticket from "./Ticket";
import User from "./User";

/** Resumo da conversa gerado por IA — uma linha por resumo (histórico). */
@Table
class ContactSummary extends Model<ContactSummary> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @ForeignKey(() => Contact)
  @Column
  contactId: number;

  @BelongsTo(() => Contact)
  contact: Contact;

  @ForeignKey(() => Ticket)
  @Column
  ticketId: number | null;

  @Column(DataType.TEXT)
  summary: string;

  @Default("gerado")
  @Column
  kind: string;

  @Default(0)
  @Column
  messageCount: number;

  @Column(DataType.DATE)
  messagesFrom: Date | null;

  @Column(DataType.DATE)
  messagesUntil: Date | null;

  @Column
  model: string | null;

  @ForeignKey(() => User)
  @Column
  userId: number | null;

  @BelongsTo(() => User)
  user: User;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default ContactSummary;
