import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  AutoIncrement,
  ForeignKey,
  DataType,
  BelongsTo
} from "sequelize-typescript";

import Ticket from "./Ticket";
import Company from "./Company";
import User from "./User";

/**
 * Uma linha por lançamento de valor no card. `valueDate` é a data da venda
 * (a pessoa pode corrigir); `createdAt` é quando foi registrada.
 */
@Table({ tableName: "TicketValueHistories" })
class TicketValueHistory extends Model<TicketValueHistory> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Ticket)
  @Column
  ticketId: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @ForeignKey(() => User)
  @Column
  userId: number | null;

  @BelongsTo(() => User)
  user: User;

  @Column(DataType.DECIMAL(12, 2))
  value: number;

  @Column(DataType.DECIMAL(12, 2))
  previousValue: number | null;

  @Column
  valueDate: Date;

  /** O tipo do valor no instante do lançamento (`monthly` | `one_time` | nulo). */
  @Column
  valueKind: string | null;

  /**
   * Venda nova somada ao card (o cliente voltou), e não correção do valor.
   * O valor DESTA venda é `value - previousValue`; a data é `valueDate`.
   */
  @Column
  isAdditionalSale: boolean;

  /** A O.S. concluída que lançou este valor (uma venda por O.S.). */
  @Column
  serviceOrderId: number | null;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default TicketValueHistory;
