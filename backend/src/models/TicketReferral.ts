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
  DataType
} from "sequelize-typescript";

import Ticket from "./Ticket";
import Company from "./Company";

/**
 * De qual anúncio o atendimento veio.
 *
 * A Meta entrega isto uma única vez, junto da primeira mensagem de quem
 * clicou num anúncio Click-to-WhatsApp. Não dá para recalcular depois: se a
 * gravação falhar, a ligação entre o anúncio e a conversa se perde.
 */
@Table({ tableName: "TicketReferrals" })
class TicketReferral extends Model<TicketReferral> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Ticket)
  @Column
  ticketId: number;

  @BelongsTo(() => Ticket)
  ticket: Ticket;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  // Id do anúncio na Meta. Chave para cruzar com gasto e desempenho.
  @Column
  sourceId: string;

  // "ad" ou "post" — post orgânico também gera referral.
  @Column
  sourceType: string;

  @Column(DataType.TEXT)
  sourceUrl: string;

  @Column(DataType.TEXT)
  headline: string;

  @Column(DataType.TEXT)
  body: string;

  @Column
  mediaType: string;

  // Id do clique, exigido pela Conversions API para devolver a venda à Meta.
  @Column(DataType.TEXT)
  ctwaClid: string;

  // Quando a venda foi devolvida à Meta. É a trava contra envio duplicado: a
  // Meta não deduplica eventos de Business Messaging, o controle é nosso.
  @Column
  conversionSentAt: Date;

  // Valor enviado, para conferir contra o relatório de anúncios depois.
  @Column
  conversionValue: number;

  @Column
  conversionEventId: string;

  // Quando o AGENDAMENTO foi devolvido à Meta (LeadSubmitted, 10/10/2026).
  @Column
  leadConversionSentAt: Date;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default TicketReferral;
