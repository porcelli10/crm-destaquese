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

/**
 * Número que pediu para não receber mais SMS.
 *
 * `companyId` nulo = **bloqueio global**, só da Destaque-se, para barrar um
 * número em todos os clientes de uma vez antes que a operadora bloqueie a
 * conta master. Com `companyId` = descadastro daquele remetente, que é o que
 * a Anatel e a LGPD descrevem.
 *
 * Ver a migration `20260807190300-create-sms-opt-outs` para o porquê dos dois
 * índices únicos parciais.
 */
@Table({ tableName: "SmsOptOuts" })
class SmsOptOut extends Model<SmsOptOut> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number | null;

  @BelongsTo(() => Company)
  company: Company;

  /** Só dígitos, com DDI — a mesma normalização usada no envio. */
  @AllowNull(false)
  @Column
  number: string;

  /** reply | manual | provider | global */
  @Default("manual")
  @AllowNull(false)
  @Column
  source: string;

  @Column(DataType.TEXT)
  reason: string | null;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default SmsOptOut;
