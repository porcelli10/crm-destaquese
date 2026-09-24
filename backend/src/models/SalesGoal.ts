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
  DataType
} from "sequelize-typescript";
import Company from "./Company";
import User from "./User";

/** Meta mensal de um vendedor — ver a migration `20260924120000-create-sales-goals`. */
@Table({ tableName: "SalesGoals" })
class SalesGoal extends Model<SalesGoal> {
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

  /** "AAAA-MM" */
  @Column(DataType.STRING(7))
  month: string;

  @AllowNull(true)
  @Column(DataType.DECIMAL(12, 2))
  valueTarget: number | null;

  @AllowNull(true)
  @Column
  countTarget: number | null;

  /** Meta de cliques no botão de ligar. */
  @AllowNull(true)
  @Column
  callsTarget: number | null;

  /** Meta de cards arrastados para a coluna "Agendado". */
  @AllowNull(true)
  @Column
  schedulesTarget: number | null;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default SalesGoal;
