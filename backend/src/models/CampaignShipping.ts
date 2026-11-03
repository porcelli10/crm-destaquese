import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  AutoIncrement,
  ForeignKey,
  BelongsTo
} from "sequelize-typescript";
import Campaign from "./Campaign";
import ContactListItem from "./ContactListItem";

@Table({ tableName: "CampaignShipping" })
class CampaignShipping extends Model<CampaignShipping> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @Column
  jobId: string;

  @Column
  number: string;

  /**
   * Por qual canal este envio sai.
   *
   * Uma linha por (campanha, contato, CANAL): sem ela o segundo canal a rodar
   * encontraria o envio do primeiro ja entregue e desistiria calado.
   */
  @Column
  channel: string;

  @Column
  message: string;

  @ForeignKey(() => ContactListItem)
  @Column
  contactId: number;

  @ForeignKey(() => Campaign)
  @Column
  campaignId: number;

  @Column
  deliveredAt: Date;

  /**
   * Tentou e nao saiu.
   *
   * Sem isto, `deliveredAt` nulo quer dizer duas coisas — ainda vai sair, e
   * ja falhou — e a campanha nunca fecha o contador.
   */
  @Column
  failedAt: Date;

  /** o motivo, em portugues, do jeito que o canal explicou */
  @Column
  failureReason: string;

  /**
   * O wamid do envio de WhatsApp. É por ele que a recusa que a Meta manda
   * DEPOIS (webhook de status) acha este envio e o vira falha.
   */
  @Column
  messageId: string;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;

  @BelongsTo(() => ContactListItem)
  contact: ContactListItem;

  @BelongsTo(() => Campaign)
  campaign: Campaign;
}

export default CampaignShipping;
