import {
  Table, Column, CreatedAt, UpdatedAt, Model, PrimaryKey, AutoIncrement,
  DataType, ForeignKey, BelongsTo
} from "sequelize-typescript";
import Company from "./Company";

/**
 * Quem pediu para não receber e-mail. `companyId` NULO é bloqueio global.
 *
 * Ver a migration: os dois índices únicos são parciais, porque `NULL` nunca é
 * igual a `NULL` e um índice só deixaria o bloqueio global ser duplicado.
 */
@Table({ tableName: "EmailOptOuts" })
class EmailOptOut extends Model<EmailOptOut> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column(DataType.INTEGER)
  companyId: number | null;

  @BelongsTo(() => Company)
  company: Company;

  @Column(DataType.STRING)
  email: string;

  @Column(DataType.STRING)
  reason: string;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default EmailOptOut;
