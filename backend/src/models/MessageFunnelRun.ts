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
  Default
} from "sequelize-typescript";

import Company from "./Company";
import MessageFunnel from "./MessageFunnel";
import Tag from "./Tag";
import Ticket from "./Ticket";

/**
 * Uma execução do funil num atendimento.
 *
 * É esta linha que permite PARAR a sequência no meio: cada passo a lê antes de
 * disparar e desiste se ela não estiver mais `andando`. Ver a migration
 * `20260902170200-create-message-funnel-runs`.
 */
@Table({ tableName: "MessageFunnelRuns" })
class MessageFunnelRun extends Model<MessageFunnelRun> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @ForeignKey(() => MessageFunnel)
  @Column
  funnelId: number;

  @BelongsTo(() => MessageFunnel)
  funnel: MessageFunnel;

  /** Fotografia: sobrevive ao funil renomeado ou apagado. */
  @Column
  funnelName: string;

  @ForeignKey(() => Ticket)
  @Column
  ticketId: number;

  @BelongsTo(() => Ticket)
  ticket: Ticket;

  @ForeignKey(() => Tag)
  @Column
  tagId: number;

  @BelongsTo(() => Tag)
  tag: Tag;

  /** `andando` | `concluido` | `parado` — ver `helpers/statusDoFunil`. */
  @Default("andando")
  @Column
  status: string;

  @Column
  stoppedReason: string;

  @Column
  stoppedAtPosition: number;

  @Column
  startedAt: Date;

  @Column
  finishedAt: Date;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default MessageFunnelRun;
