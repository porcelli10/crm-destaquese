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
  DataType
} from "sequelize-typescript";

import Company from "./Company";
import User from "./User";

/** Um "Fechar semana" de um técnico: o que foi pago e de qual período. */
@Table({ tableName: "TechnicianCommissionClosings" })
class TechnicianCommissionClosing extends Model<TechnicianCommissionClosing> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @ForeignKey(() => User)
  @Column
  technicianId: number | null;

  @BelongsTo(() => User, "technicianId")
  technician: User;

  /** Fotografia: o nome sobrevive ao usuário apagado. */
  @Column
  technicianName: string | null;

  @Column(DataType.DATEONLY)
  periodStart: string;

  @Column(DataType.DATEONLY)
  periodEnd: string;

  @Column
  ordersCount: number;

  @Column(DataType.DECIMAL(12, 2))
  baseTotal: number;

  @Column(DataType.DECIMAL(12, 2))
  total: number;

  @Column
  closedByUserId: number | null;

  @Column
  closedByName: string | null;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default TechnicianCommissionClosing;
