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
 * A conta de telefonia da empresa — ver a migration
 * `20260929180000`. **O `clientSecret` é cifrado e nunca sai por API.**
 */
@Table({ tableName: "VoipIntegrations" })
class VoipIntegration extends Model<VoipIntegration> {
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

  /** O provedor — ver `services/VoipServices/provedorDeVoz`. */
  @AllowNull(false)
  @Column(DataType.STRING)
  provider: string;

  @AllowNull(false)
  @Column(DataType.STRING)
  clientId: string;

  @AllowNull(false)
  @Column(DataType.TEXT)
  clientSecret: string;

  @Default(true)
  @AllowNull(false)
  @Column
  record: boolean;

  @Default(true)
  @AllowNull(false)
  @Column
  active: boolean;

  @AllowNull(false)
  @Column(DataType.STRING)
  webhookToken: string;

  @Column(DataType.STRING)
  callbackCode: string | null;

  /** Digital Vox: o `device_id` — a linha que paga a ligação. */
  @Column(DataType.STRING)
  deviceId: string | null;

  /** O servidor da API, quando o provedor tem mais de um. */
  @Column(DataType.STRING)
  serverUrl: string | null;

  /**
   * `softphone` (o PC disca pelo MicroSIP, via link `sip:`) ou `api` (o
   * click2call do provedor) — ver a migration `20260929220000`.
   */
  @Default("softphone")
  @AllowNull(false)
  @Column(DataType.STRING)
  dialMode: string;

  @Column(DataType.TEXT)
  lastError: string | null;

  @Column(DataType.DATE)
  lastCheckedAt: Date | null;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default VoipIntegration;
