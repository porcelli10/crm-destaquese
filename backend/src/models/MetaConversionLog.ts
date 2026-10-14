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

export type OrigemDaConversao = "venda" | "agendamento" | "automacao" | "teste";

/**
 * Uma tentativa de devolver um evento à Meta: o que foi, para qual destino, e
 * por que falhou. É o que responde "a campanha não está vendo minhas
 * conversões?" sem abrir log de container.
 */
@Table({ tableName: "MetaConversionLogs" })
class MetaConversionLog extends Model<MetaConversionLog> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @ForeignKey(() => Ticket)
  @Column
  ticketId: number;

  @BelongsTo(() => Ticket)
  ticket: Ticket;

  @Column
  configId: number;

  @Column
  configName: string;

  @Column
  datasetId: string;

  @Column
  eventName: string;

  @Column
  eventId: string;

  @Column(DataType.DECIMAL(12, 2))
  value: number;

  @Column
  origin: OrigemDaConversao;

  @Column
  status: "enviado" | "falhou";

  @Column(DataType.TEXT)
  error: string;

  @Column
  automationId: number;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default MetaConversionLog;
