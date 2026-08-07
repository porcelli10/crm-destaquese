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
  Default,
  AllowNull,
  DataType
} from "sequelize-typescript";

import Company from "./Company";
import Campaign from "./Campaign";
import User from "./User";

export type TipoTransacaoSms = "credit" | "debit" | "refund";

/**
 * Uma linha do extrato de SMS. Toda entrada e toda saída de segmento aparece
 * aqui — é o que responde "para onde foram meus créditos?" sem depender de
 * log de container.
 *
 * `segments` é sempre POSITIVO; o sinal está no `type`.
 */
@Table({ tableName: "SmsTransactions" })
class SmsTransaction extends Model<SmsTransaction> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @AllowNull(false)
  @Column
  type: TipoTransacaoSms;

  @AllowNull(false)
  @Column
  segments: number;

  /** Saldo depois desta linha, para conferir o extrato sem recalcular tudo. */
  @Default(0)
  @AllowNull(false)
  @Column
  balanceAfter: number;

  @Column(DataType.TEXT)
  description: string | null;

  @ForeignKey(() => Campaign)
  @Column
  campaignId: number | null;

  @BelongsTo(() => Campaign)
  campaign: Campaign;

  /** Quem liberou o crédito, quando a entrada é manual (super admin). */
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

export default SmsTransaction;
