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
  Default
} from "sequelize-typescript";

import Company from "./Company";

/**
 * Um motivo de finalização cadastrado pela empresa.
 *
 * A lista é fechada de propósito: é ela que faz o relatório somar. A observação
 * livre de quem fechou fica no próprio ticket (`Tickets.closeNote`), porque
 * texto livre não agrupa.
 *
 * Não existe apagar: `active = false` tira do modal e mantém o motivo
 * explicando os atendimentos que já foram fechados por ele.
 */
@Table({ tableName: "TicketCloseReasons" })
class TicketCloseReason extends Model<TicketCloseReason> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @Column
  name: string;

  @Default(true)
  @Column
  active: boolean;

  @Default(0)
  @Column
  position: number;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default TicketCloseReason;
