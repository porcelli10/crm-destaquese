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
 * Saldo de SMS da empresa, em **segmentos** (não em reais).
 *
 * Um registro por empresa. Ver a migration
 * `20260807190100-create-sms-balances` para o porquê da unidade e do
 * pré-pago.
 */
@Table({ tableName: "SmsBalances" })
class SmsBalance extends Model<SmsBalance> {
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

  /**
   * Segmentos disponíveis. **Nunca fica negativo**: o débito é condicional
   * (`WHERE balance >= N`), porque saldo negativo aqui é SMS que a
   * Destaque-se pagou ao provedor e não recebeu do cliente.
   */
  @Default(0)
  @AllowNull(false)
  @Column
  balance: number;

  /**
   * Teto diário de segmentos. `0` = sem teto.
   *
   * Protege a conta MASTER, não o cliente: a conta do provedor é uma só, e um
   * cliente disparando para lista comprada derruba a reputação dela — o SMS
   * para para todos os outros clientes junto.
   */
  @Default(0)
  @AllowNull(false)
  @Column
  dailyLimit: number;

  /** Remetente exibido, quando o provedor permitir alfanumérico. */
  @Column(DataType.STRING)
  senderName: string | null;

  /**
   * Enquanto falso, a empresa não dispara nem vê a opção de SMS na campanha.
   * É o interruptor da Destaque-se: contratou, liga.
   */
  @Default(false)
  @AllowNull(false)
  @Column
  enabled: boolean;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default SmsBalance;
