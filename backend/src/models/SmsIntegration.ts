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
  Unique,
  DataType
} from "sequelize-typescript";

import Company from "./Company";

/**
 * A conta de SMS do PRÓPRIO cliente, conectada ao CRM (BYOA).
 *
 * Uma por empresa. Ver a migration `20260825160000-create-sms-integrations`
 * para o porquê de o dinheiro não passar mais pela Destaque-se.
 *
 * **`apiKey` nunca sai por API** — quem monta a resposta expõe só `hasKey`.
 */
@Table({ tableName: "SmsIntegrations" })
class SmsIntegration extends Model<SmsIntegration> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @Unique
  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @Default("comtele")
  @AllowNull(false)
  @Column(DataType.STRING)
  provider: string;

  @AllowNull(false)
  @Column(DataType.TEXT)
  apiKey: string;

  @Column(DataType.STRING)
  senderName: string | null;

  @Default(true)
  @AllowNull(false)
  @Column
  active: boolean;

  @Column(DataType.TEXT)
  lastError: string | null;

  @Column(DataType.DATE)
  lastCheckedAt: Date | null;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default SmsIntegration;
