import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  ForeignKey,
  BelongsTo,
  AutoIncrement,
  DataType,
  Default
} from "sequelize-typescript";

import MediaAsset from "./MediaAsset";
import MessageFunnel from "./MessageFunnel";

/**
 * Um passo do funil.
 *
 * `delayMinutes` é contado do INÍCIO do funil, não do passo anterior — ver a
 * migration. É o que permite enfileirar todos os passos de uma vez.
 */
@Table({ tableName: "MessageFunnelSteps" })
class MessageFunnelStep extends Model<MessageFunnelStep> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => MessageFunnel)
  @Column
  funnelId: number;

  @BelongsTo(() => MessageFunnel)
  funnel: MessageFunnel;

  @Default(0)
  @Column
  position: number;

  /** `whatsapp` | `sms` | `email` */
  @Column
  channel: string;

  @Default(0)
  @Column
  delayMinutes: number;

  @Column(DataType.TEXT)
  body: string;

  @Column
  subject: string;

  @Column
  templateName: string;

  @Column
  templateLanguage: string;

  /** JSON das variáveis do template (ver helpers/variaveisDaCampanha). */
  @Column(DataType.TEXT)
  templateVariables: string;

  @ForeignKey(() => MediaAsset)
  @Column
  mediaId: number;

  @BelongsTo(() => MediaAsset)
  media: MediaAsset;

  @Default(true)
  @Column
  active: boolean;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default MessageFunnelStep;
