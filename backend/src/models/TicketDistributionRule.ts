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
  AllowNull,
  Default,
  DataType
} from "sequelize-typescript";
import Company from "./Company";
import User from "./User";

/**
 * Uma fatia do rateio de atendimentos novos, por empresa.
 *
 * `weight` é relativo (5/3/2 diz o mesmo que 50/30/20) e `assignedCount` é o
 * que torna o rateio determinístico em vez de sorteado — ver a migration
 * `20260903180000-create-ticket-distribution-rules` e
 * `helpers/distribuicaoPorPeso`.
 */
@Table({ tableName: "TicketDistributionRules" })
class TicketDistributionRule extends Model<TicketDistributionRule> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @ForeignKey(() => User)
  @Column
  userId: number;

  @BelongsTo(() => User)
  user: User;

  @Default(1)
  @Column
  weight: number;

  @Default(true)
  @Column
  active: boolean;

  @Default(0)
  @Column
  assignedCount: number;

  @AllowNull(true)
  @Column(DataType.DATE)
  lastAssignedAt: Date | null;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default TicketDistributionRule;
