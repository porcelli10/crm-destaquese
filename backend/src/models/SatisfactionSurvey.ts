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

import Company from "./Company";
import Ticket from "./Ticket";
import Contact from "./Contact";
import Whatsapp from "./Whatsapp";
import User from "./User";

/**
 * Uma pesquisa de satisfação enviada ao finalizar um atendimento.
 *
 * `rate` nulo = ainda sem resposta. Respondida, ou passado o `expiresAt`, ela
 * deixa de ser procurada pelo webhook.
 */
@Table({ tableName: "SatisfactionSurveys" })
class SatisfactionSurvey extends Model<SatisfactionSurvey> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @ForeignKey(() => Ticket)
  @Column
  ticketId: number;

  @BelongsTo(() => Ticket)
  ticket: Ticket;

  @ForeignKey(() => Contact)
  @Column
  contactId: number;

  @BelongsTo(() => Contact)
  contact: Contact;

  @ForeignKey(() => Whatsapp)
  @Column
  whatsappId: number;

  @BelongsTo(() => Whatsapp)
  whatsapp: Whatsapp;

  /** Quem atendeu. Nulo = a FixIA (ninguém do CRM). */
  @ForeignKey(() => User)
  @Column
  userId: number;

  @BelongsTo(() => User)
  user: User;

  /** Fotografia do nome de quem atendeu. */
  @Column
  userName: string;

  @Column
  sentAt: Date;

  @Column
  expiresAt: Date;

  @Column
  rate: number;

  @Column
  answeredAt: Date;

  /** "finalizar" (ao finalizar o atendimento) ou "coluna" (automação do Kanban). */
  @Column
  origem: string;

  /** "1a5" ou "3" (Excelente 3, Boa 2, Pode melhorar 1). */
  @Column
  escala: string;

  /** Fotografia da ação no envio (JSON) — ver helpers/pesquisaPorColuna. */
  @Column(DataType.TEXT)
  config: string;

  @Column
  googleLinkSentAt: Date;

  @Column
  automationId: number;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default SatisfactionSurvey;
