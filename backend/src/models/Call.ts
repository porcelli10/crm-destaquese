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
  Default,
  AllowNull,
  DataType
} from "sequelize-typescript";

import Company from "./Company";
import Ticket from "./Ticket";
import Contact from "./Contact";
import User from "./User";

/** Uma ligação feita pelo CRM — ver a migration `20260929180000`. */
@Table({ tableName: "Calls" })
class Call extends Model<Call> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @ForeignKey(() => Ticket)
  @Column
  ticketId: number | null;

  @BelongsTo(() => Ticket)
  ticket: Ticket;

  @ForeignKey(() => Contact)
  @Column
  contactId: number | null;

  @BelongsTo(() => Contact)
  contact: Contact;

  @ForeignKey(() => User)
  @Column
  userId: number | null;

  @BelongsTo(() => User)
  user: User;

  @Default("directcall")
  @AllowNull(false)
  @Column(DataType.STRING)
  provider: string;

  @Column(DataType.STRING)
  externalId: string | null;

  @AllowNull(false)
  @Column(DataType.STRING)
  origin: string;

  @AllowNull(false)
  @Column(DataType.STRING)
  destination: string;

  @Default("iniciando")
  @AllowNull(false)
  @Column(DataType.STRING)
  status: string;

  @Column(DataType.STRING)
  rawStatus: string | null;

  @Column(DataType.DATE)
  answeredAt: Date | null;

  @Column(DataType.DATE)
  endedAt: Date | null;

  @Column(DataType.INTEGER)
  durationSec: number | null;

  @Column(DataType.DECIMAL(10, 4))
  cost: number | null;

  @Column(DataType.TEXT)
  recordingUrl: string | null;

  @Column(DataType.TEXT)
  failureReason: string | null;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default Call;
