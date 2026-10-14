import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  AutoIncrement,
  ForeignKey,
  DataType
} from "sequelize-typescript";

import Company from "./Company";
import Ticket from "./Ticket";

/**
 * Um clique registrado pela landing page, antes de a pessoa escrever.
 *
 * `ticketId` nulo quer dizer "ainda não virou conversa". É a diferença entre o
 * número de cliques que o Google conta e o de atendimentos que o CRM vê.
 */
@Table({ tableName: "LeadClicks" })
class LeadClick extends Model<LeadClick> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @Column
  code: string;

  @Column(DataType.TEXT)
  gclid: string;

  @Column(DataType.TEXT)
  wbraid: string;

  @Column(DataType.TEXT)
  gbraid: string;

  @Column(DataType.TEXT)
  fbclid: string;

  @Column
  utmSource: string;

  @Column
  utmMedium: string;

  @Column(DataType.TEXT)
  utmCampaign: string;

  @Column(DataType.TEXT)
  utmContent: string;

  @Column(DataType.TEXT)
  utmTerm: string;

  @Column(DataType.TEXT)
  page: string;

  @ForeignKey(() => Ticket)
  @Column
  ticketId: number;

  @Column
  matchedAt: Date;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default LeadClick;
