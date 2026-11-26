import {
  Table, Column, CreatedAt, UpdatedAt, Model, PrimaryKey, AutoIncrement,
  DataType, ForeignKey, BelongsTo, Default
} from "sequelize-typescript";
import Company from "./Company";
import ServiceOrder from "./ServiceOrder";
import Contact from "./Contact";
import User from "./User";

/**
 * Conta a receber ou a pagar DA LOJA. Ver a migration para o desenho.
 *
 * Não confundir com `Invoices`, que é a cobrança da assinatura do CRM.
 */
@Table({ tableName: "FinancialEntries" })
class FinancialEntry extends Model<FinancialEntry> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  // "receita" | "despesa" — o valor é sempre positivo.
  @Column(DataType.STRING)
  type: string;

  @Column(DataType.STRING)
  description: string;

  @Column(DataType.STRING)
  category: string;

  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  amount: number;

  @Column(DataType.DATEONLY)
  dueDate: string;

  // Vazio = em aberto. Marcar como pago nunca apaga o vencimento.
  @Column(DataType.DATEONLY)
  paidAt: string;

  @Column(DataType.STRING)
  paymentMethod: string;

  @Column(DataType.TEXT)
  notes: string;

  @ForeignKey(() => ServiceOrder)
  @Column
  serviceOrderId: number;

  @BelongsTo(() => ServiceOrder)
  serviceOrder: ServiceOrder;

  /** O card do Kanban cuja venda gerou esta receita (2026-11-03). */
  @Column
  ticketId: number | null;

  /**
   * Qual venda do card: nulo = a primeira; preenchido = a linha
   * `TicketValueHistories` da venda nova (o cliente voltou).
   */
  @Column
  saleHistoryId: number | null;

  @ForeignKey(() => Contact)
  @Column
  contactId: number;

  @BelongsTo(() => Contact)
  contact: Contact;

  @ForeignKey(() => User)
  @Column
  userId: number;

  @BelongsTo(() => User)
  user: User;

  /** Venda do PDV que originou este lançamento. */
  @Column
  pdvSaleId: number | null;

  /**
   * Quando este lançamento foi cobrado pela última vez (WhatsApp ou SMS).
   *
   * Responde "já cobrei este?" olhando a lista — a pergunta que hoje não tem
   * resposta em lugar nenhum. Sem ele, a única forma de saber seria abrir a
   * conversa do cliente e procurar.
   */
  @Column(DataType.DATE)
  lastChargedAt: Date;

  /**
   * Quantas vezes já foi cobrado. É informação diferente do carimbo: uma vez é
   * lembrete, três é insistência — e é o que a régua automática vai ler para
   * não repetir sozinha o que uma pessoa já mandou à mão.
   */
  @Default(0)
  @Column(DataType.INTEGER)
  chargeCount: number;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default FinancialEntry;
