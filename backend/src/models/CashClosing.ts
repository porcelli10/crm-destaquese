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

/** O fechamento do caixa de um dia. Uma linha por empresa por dia. */
@Table({ tableName: "CashClosings" })
class CashClosing extends Model<CashClosing> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @Column(DataType.DATEONLY)
  date: string;

  @Column(DataType.DECIMAL(12, 2))
  entradas: number;

  @Column(DataType.DECIMAL(12, 2))
  cartao: number;

  @Column(DataType.DECIMAL(5, 2))
  impostoPct: number;

  @Column(DataType.DECIMAL(5, 2))
  taxaCartaoPct: number;

  @Column(DataType.DECIMAL(12, 2))
  imposto: number;

  @Column(DataType.DECIMAL(12, 2))
  taxaCartao: number;

  @Column(DataType.DECIMAL(12, 2))
  despesas: number;

  @Column(DataType.DECIMAL(12, 2))
  sobrou: number;

  @Column(DataType.DECIMAL(12, 2))
  systemEntradas: number | null;

  @Column(DataType.DECIMAL(12, 2))
  systemCartao: number | null;

  @Column(DataType.DECIMAL(12, 2))
  systemDespesas: number | null;

  @Column(DataType.TEXT)
  notes: string | null;

  @ForeignKey(() => User)
  @Column
  userId: number | null;

  @BelongsTo(() => User)
  user: User;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default CashClosing;
