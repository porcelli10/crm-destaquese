import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  AutoIncrement,
  BelongsToMany,
  ForeignKey,
  BelongsTo,
  HasMany,
  Default
} from "sequelize-typescript";
import Company from "./Company";
import Pipeline from "./Pipeline";
import Ticket from "./Ticket";
import TicketTag from "./TicketTag";

@Table
class Tag extends Model<Tag> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @Column
  name: string;

  @Column
  color: string;

  @HasMany(() => TicketTag)
  ticketTags: TicketTag[];

  @BelongsToMany(() => Ticket, () => TicketTag)
  tickets: Ticket[];

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;

  @Column
  kanban: number;

  // Posição da coluna no pipeline do Kanban (ordenação)
  @Default(0)
  @Column
  position: number;

  /**
   * De qual funil é esta coluna. Só faz sentido em coluna de Kanban: etiqueta
   * comum de contato não pertence a quadro nenhum, e fica com nulo.
   */
  @ForeignKey(() => Pipeline)
  @Column
  pipelineId: number | null;

  @BelongsTo(() => Pipeline, "pipelineId")
  pipeline: Pipeline;
}

export default Tag;
