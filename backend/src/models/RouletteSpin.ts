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
  Default,
  AllowNull
} from "sequelize-typescript";
import Company from "./Company";
import Contact from "./Contact";
import Ticket from "./Ticket";
import User from "./User";
import Roulette from "./Roulette";
import RoulettePrize from "./RoulettePrize";

/**
 * Um giro: o lead, o cupom e o comprovante na mesma linha.
 *
 * É esta tabela que responde "esta pessoa já girou?", "este código é válido?"
 * e "este cupom já foi usado?" — as três perguntas feitas por alguém com um
 * brinde na mão.
 */
@Table
class RouletteSpin extends Model<RouletteSpin> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @ForeignKey(() => Roulette)
  @AllowNull(true)
  @Column
  rouletteId: number | null;

  @BelongsTo(() => Roulette, "rouletteId")
  roulette: Roulette;

  @ForeignKey(() => RoulettePrize)
  @AllowNull(true)
  @Column
  prizeId: number | null;

  @BelongsTo(() => RoulettePrize, "prizeId")
  prize: RoulettePrize;

  /**
   * FOTOGRAFIA do que foi ganho, copiada no instante do giro. Renomear a fatia
   * amanhã não pode reescrever o que o cliente ganhou ontem — mesma razão de
   * `Tickets.closeReason` e de `TicketOrigins`.
   */
  @Column
  prizeLabel: string;

  @ForeignKey(() => Contact)
  @AllowNull(true)
  @Column
  contactId: number | null;

  @BelongsTo(() => Contact, "contactId")
  contact: Contact;

  @ForeignKey(() => Ticket)
  @AllowNull(true)
  @Column
  ticketId: number | null;

  @BelongsTo(() => Ticket, "ticketId")
  ticket: Ticket;

  /**
   * O que a pessoa digitou. Não é cópia inútil do contato: o
   * `CreateOrUpdateContactService` **não sobrescreve nome posto por atendente**,
   * então o contato pode continuar se chamando "Cliente 5511" e o nome do
   * formulário se perderia.
   */
  @Column
  name: string;

  /** Já normalizado (DDI e 9º dígito) — é por ele que a trava pergunta. */
  @Column
  phone: string;

  @AllowNull(true)
  @Column
  email: string | null;

  /** Nulo quando a fatia é "não foi dessa vez": não há o que resgatar. */
  @AllowNull(true)
  @Column
  couponCode: string | null;

  /** `pendente` | `resgatado` | `expirado` */
  @Default("pendente")
  @Column
  status: string;

  @AllowNull(true)
  @Column
  expiresAt: Date | null;

  @AllowNull(true)
  @Column
  redeemedAt: Date | null;

  @ForeignKey(() => User)
  @AllowNull(true)
  @Column
  redeemedByUserId: number | null;

  @BelongsTo(() => User, "redeemedByUserId")
  redeemedBy: User;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default RouletteSpin;
