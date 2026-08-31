import {
  Table, Column, CreatedAt, UpdatedAt, Model, PrimaryKey, AutoIncrement,
  DataType, ForeignKey, BelongsTo, Default
} from "sequelize-typescript";
import Company from "./Company";
import FinancialEntry from "./FinancialEntry";
import ChargeRuleStep from "./ChargeRuleStep";
import User from "./User";

/**
 * Uma cobrança que saiu. Ver a migration: esta tabela serve à dedup da régua,
 * ao histórico da tela e à API do ERP do cliente ao mesmo tempo.
 */
@Table({ tableName: "ChargeDispatches" })
class ChargeDispatch extends Model<ChargeDispatch> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @ForeignKey(() => FinancialEntry)
  @Column
  financialEntryId: number;

  @BelongsTo(() => FinancialEntry)
  financialEntry: FinancialEntry;

  @ForeignKey(() => ChargeRuleStep)
  @Column(DataType.INTEGER)
  chargeRuleStepId: number | null;

  @BelongsTo(() => ChargeRuleStep)
  chargeRuleStep: ChargeRuleStep;

  /** Fotografia: sobrevive à etapa apagada, e é por ele que a dedup funciona. */
  @Column(DataType.INTEGER)
  stepOffsetDays: number | null;

  @Column(DataType.STRING)
  stepName: string;

  /** "regua" | "manual" */
  @Default("regua")
  @Column(DataType.STRING)
  origin: string;

  @ForeignKey(() => User)
  @Column(DataType.INTEGER)
  userId: number | null;

  @BelongsTo(() => User)
  user: User;

  @Default({})
  @Column(DataType.JSONB)
  results: Record<string, { ok: boolean; motivo?: string; detalhe?: string }>;

  @Default(false)
  @Column(DataType.BOOLEAN)
  delivered: boolean;

  @Column(DataType.TEXT)
  message: string;

  @Column(DataType.INTEGER)
  daysOverdue: number | null;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default ChargeDispatch;
