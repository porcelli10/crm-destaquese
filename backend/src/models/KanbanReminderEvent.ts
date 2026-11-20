import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  AutoIncrement,
  ForeignKey,
  DataType
} from "sequelize-typescript";

import Ticket from "./Ticket";
import Company from "./Company";
import User from "./User";

/**
 * O que a pessoa fez com o lembrete do Kanban, e o "ainda negociando" que tira
 * um card do aviso por alguns dias. Ver a migration
 * `20261120120000-create-kanban-reminder-events` e `helpers/lembreteDoKanban`.
 */
@Table({ tableName: "KanbanReminderEvents" })
class KanbanReminderEvent extends Model<KanbanReminderEvent> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @ForeignKey(() => User)
  @Column
  userId: number;

  @ForeignKey(() => Ticket)
  @Column
  ticketId: number;

  @Column
  type: string;

  @Column(DataType.DATE)
  until: Date | null;

  @Column(DataType.JSONB)
  payload: Record<string, any> | null;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default KanbanReminderEvent;
