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
import type { Recorrencia } from "../helpers/recorrenciaDaTarefa";

export type StatusDaTarefa = "pendente" | "concluida";

/**
 * Uma tarefa da equipe — "ligar para o cliente amanhã às 14h", "conferir se a
 * peça chegou". Pode estar amarrada a um atendimento (e então aparece no card
 * do Kanban e ao lado da conversa) ou ser solta.
 *
 * `notifyAt` é derivado (`dueAt - remindMinutesBefore`) e gravado pelo
 * serviço, nunca pela mão: é a coluna que o job de aviso consulta.
 */
@Table({ tableName: "Tasks" })
class Task extends Model<Task> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @Column
  title: string;

  @Column(DataType.TEXT)
  description: string | null;

  @Default("pendente")
  @Column
  status: StatusDaTarefa;

  @Column(DataType.DATE)
  dueAt: Date | null;

  @Default(0)
  @Column
  remindMinutesBefore: number;

  @Column(DataType.DATE)
  notifyAt: Date | null;

  @Column(DataType.DATE)
  notifiedAt: Date | null;

  /** Na recorrente, a última vez que alguém a concluiu — ela continua pendente. */
  @Column(DataType.DATE)
  completedAt: Date | null;

  /**
   * Nulo = tarefa única. Preenchida, a tarefa representa a ocorrência da vez
   * (`dueAt`) e anda sozinha para a próxima — ver `helpers/recorrenciaDaTarefa`.
   */
  @Column(DataType.JSONB)
  recurrence: Recorrencia | null;

  /** O responsável — quem recebe o aviso. */
  @ForeignKey(() => User)
  @Column
  userId: number | null;

  @BelongsTo(() => User, "userId")
  user: User;

  @ForeignKey(() => User)
  @Column
  createdBy: number | null;

  @BelongsTo(() => User, "createdBy")
  creator: User;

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

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default Task;
