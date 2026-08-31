import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  AutoIncrement,
  DataType,
  ForeignKey,
  BelongsTo
} from "sequelize-typescript";
import Company from "./Company";
import Ticket from "./Ticket";
import Tag from "./Tag";
import KanbanAutomation from "./KanbanAutomation";

/** O que aconteceu com UMA ação dentro da execução. */
export interface AcaoExecutada {
  /** `template`, `notify`, `agent_pause`… o mesmo vocabulário do builder. */
  type: string;
  ok: boolean;
  /** Por que falhou, ou o que a ação registrou. Ausente quando não há o que dizer. */
  motivo?: string;
}

export type StatusDaExecucao = "sucesso" | "falha" | "parcial";

/**
 * O registro de execução de uma automação do Kanban.
 *
 * Uma linha por AUTOMAÇÃO executada, com as ações dentro de `actions`. Ver a
 * migration para o porquê de cada decisão; o resumo é:
 *
 * - **`automationName` e `columnName` são fotografia** — renomear a automação
 *   ou a coluna não reescreve o que a tela já contou. As FKs são SET NULL para
 *   o histórico sobreviver a apagar a automação, que é justamente quando
 *   alguém vai querer olhar.
 * - **`status: "parcial"`** existe porque a fila de ações é best-effort: uma
 *   ação que falha não interrompe as seguintes. Colapsar isso em sucesso ou
 *   falha esconderia o caso que se vai investigar.
 */
@Table({ tableName: "KanbanAutomationRuns" })
class KanbanAutomationRun extends Model<KanbanAutomationRun> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Ticket)
  @Column
  ticketId: number;

  @BelongsTo(() => Ticket)
  ticket: Ticket;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @ForeignKey(() => KanbanAutomation)
  @Column
  automationId: number;

  @BelongsTo(() => KanbanAutomation)
  automation: KanbanAutomation;

  @ForeignKey(() => Tag)
  @Column
  tagId: number;

  @BelongsTo(() => Tag)
  tag: Tag;

  @Column
  automationName: string;

  @Column
  columnName: string;

  /** "on_enter" | "on_leave" | "idle" */
  @Column
  event: string;

  @Column
  status: StatusDaExecucao;

  /** JSON de `AcaoExecutada[]`, na ordem em que rodaram. */
  @Column(DataType.TEXT)
  actions: string;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default KanbanAutomationRun;
