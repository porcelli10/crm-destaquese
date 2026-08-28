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
import { ResultadoDoMotivo } from "../helpers/resultadoDoMotivo";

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

  /**
   * O que este motivo significa para o negócio: `ganho`, `perda` ou `neutro`.
   *
   * É o que permite cruzar o motivo do fechamento com a origem do lead numa
   * TAXA — sem ele o relatório mostra a repartição e para por aí, porque a
   * lista é livre por empresa e o CRM não tem como saber qual desfecho é o bom.
   *
   * `neutro` é o padrão e não é indecisão: ele tira do denominador o que nunca
   * foi oportunidade de venda ("Pós-venda / Garantia", "Contato duplicado").
   * Ver `helpers/resultadoDoMotivo.ts`.
   */
  @Default("neutro")
  @Column
  outcome: ResultadoDoMotivo;

  @Default(0)
  @Column
  position: number;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default TicketCloseReason;
