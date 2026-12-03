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
import User from "./User";

/** O vocabulário dos acontecimentos. Cresce; por isso não é um ENUM no banco. */
export type TipoDeEventoDoTicket =
  | "accepted"
  | "returned"
  | "closed"
  | "transferred"
  | "column_changed"
  /** Clicou no botão de ligar (o número foi para o celular pelo ntfy). */
  | "call_requested"
  /** Ligou pelo CRM: a ligação foi aceita pelo provedor de telefonia. */
  | "call_placed"
  /** A ligação feita pelo CRM terminou — atendida ou não, com a duração. */
  | "call_ended"
  /** Alguém marcou no painel de Orçamentos se o cliente aprovou ou recusou (23/11/2026). */
  | "quote_decision"
  /** Botão "Registrar presença" no card em agendamento (02/12/2026). */
  | "attendance_confirmed"
  /** Horário + tolerância passou sem presença: o card foi para a coluna de falta. */
  | "attendance_missed"
  /** Alguém pôs um participante (o técnico, por exemplo) no atendimento (04/12/2026). */
  | "participant_added"
  /** O participante saiu ou foi tirado do atendimento. */
  | "participant_removed";

/**
 * O que aconteceu com o atendimento, além das mensagens.
 *
 * Uma linha por acontecimento, nunca um estado que se reescreve: a segunda
 * transferência não pode apagar a primeira, que é justamente o que se procura
 * quando algo deu errado.
 *
 * O `payload` é uma FOTOGRAFIA — nomes copiados no instante do acontecimento,
 * nunca lidos por join. Renomear uma coluna do Kanban ou desativar um motivo
 * de finalização amanhã não reescreve o passado. Mesma razão de
 * `Tickets.closeReason` e de `TicketOrigins`.
 */
@Table({ tableName: "TicketEvents" })
class TicketEvent extends Model<TicketEvent> {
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

  @Column
  type: TipoDeEventoDoTicket;

  /**
   * Quem fez. NULO é legítimo e frequente — o fechamento por inatividade, a
   * automação do Kanban e a API externa não têm pessoa por trás. A tela
   * escreve "o sistema" nesses casos, e nunca chuta um nome.
   */
  @ForeignKey(() => User)
  @Column
  userId: number;

  @BelongsTo(() => User)
  user: User;

  @Column(DataType.JSONB)
  payload: Record<string, any>;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default TicketEvent;
