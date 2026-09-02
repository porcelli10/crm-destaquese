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
import { StatusDeSms } from "../helpers/statusDeSms";

/**
 * Um SMS que chegou ao provedor, e o status de entrega dele.
 *
 * Ver a migration `20260902120000-create-sms-messages`: ela existe porque no
 * BYOA o CRM não debita nada e portanto não guardava linha de envio nenhuma —
 * e porque o Dizparos entrega status só por WEBHOOK, sem endpoint de consulta.
 */
@Table({ tableName: "SmsMessages" })
class SmsMessage extends Model<SmsMessage> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  /** Fotografia: a empresa pode trocar de provedor, a linha não muda. */
  @AllowNull(false)
  @Column(DataType.STRING)
  provider: string;

  /**
   * O id da mensagem no provedor. **É o que amarra o webhook a esta linha.**
   * Nulo é normal: a Comtele nova não devolve id nenhum.
   */
  @Column(DataType.STRING)
  reference: string | null;

  @AllowNull(false)
  @Column(DataType.STRING)
  number: string;

  @Column(DataType.TEXT)
  body: string | null;

  @Default(1)
  @AllowNull(false)
  @Column(DataType.INTEGER)
  segments: number;

  /** A escala do CRM — ver `helpers/statusDeSms`. */
  @Default("aceito")
  @AllowNull(false)
  @Column(DataType.STRING)
  status: StatusDeSms;

  /** O `type` cru do provedor, que a nossa escala colapsa de propósito. */
  @Column(DataType.INTEGER)
  statusCode: number | null;

  @Column(DataType.TEXT)
  statusDetail: string | null;

  @Column(DataType.DATE)
  statusAt: Date | null;

  /** `webhook_event_id` do último evento aplicado — o provedor reenvia. */
  @Column(DataType.STRING)
  lastEventId: string | null;

  @Column(DataType.TEXT)
  reply: string | null;

  @Column(DataType.DATE)
  repliedAt: Date | null;

  @ForeignKey(() => Campaign)
  @Column(DataType.INTEGER)
  campaignId: number | null;

  @BelongsTo(() => Campaign)
  campaign: Campaign;

  @Column(DataType.STRING)
  origin: string | null;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default SmsMessage;
