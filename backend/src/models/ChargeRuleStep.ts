import {
  Table, Column, CreatedAt, UpdatedAt, Model, PrimaryKey, AutoIncrement,
  DataType, ForeignKey, BelongsTo, Default
} from "sequelize-typescript";
import Company from "./Company";

/** Os canais de uma etapa. Ver a migration para o porquê de serem por etapa. */
export interface CanaisDaEtapa {
  email?: boolean;
  whatsapp?: boolean;
  sms?: boolean;
}

/**
 * Uma etapa da régua de cobrança. Ver a migration para o desenho.
 *
 * `offsetDays` é relativo ao VENCIMENTO: negativo antes, positivo depois.
 */
@Table({ tableName: "ChargeRuleSteps" })
class ChargeRuleStep extends Model<ChargeRuleStep> {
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

  @Default(0)
  @Column(DataType.INTEGER)
  offsetDays: number;

  @Default(true)
  @Column(DataType.BOOLEAN)
  active: boolean;

  @Default({ email: true, whatsapp: true, sms: false })
  @Column(DataType.JSONB)
  channels: CanaisDaEtapa;

  @Default(true)
  @Column(DataType.BOOLEAN)
  cascade: boolean;

  @Column(DataType.TEXT)
  message: string;

  @Column(DataType.STRING)
  templateName: string;

  @Default("pt_BR")
  @Column(DataType.STRING)
  templateLanguage: string;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default ChargeRuleStep;
