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
  BelongsTo,
  Default
} from "sequelize-typescript";
import Company from "./Company";

/** Situação de O.S. criada pela empresa; equivale a uma etapa fixa (`baseStatus`). */
@Table({ tableName: "ServiceOrderSituations" })
class ServiceOrderSituation extends Model<ServiceOrderSituation> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @Column(DataType.STRING)
  name: string;

  @Default("#6B7280")
  @Column(DataType.STRING)
  color: string;

  @Column(DataType.STRING)
  baseStatus: string;

  @Default(0)
  @Column
  position: number;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default ServiceOrderSituation;
