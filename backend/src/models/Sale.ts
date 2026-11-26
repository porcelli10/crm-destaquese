import {
  Table, Column, CreatedAt, UpdatedAt, Model, PrimaryKey, AutoIncrement,
  DataType, ForeignKey, BelongsTo, HasMany, Default
} from "sequelize-typescript";
import Company from "./Company";
import Contact from "./Contact";
import User from "./User";
import SaleItem from "./SaleItem";
import SalePayment from "./SalePayment";

/** Venda do PDV. Só "fechada" dá baixa no estoque e gera lançamento financeiro. */
@Table({ tableName: "Sales" })
class Sale extends Model<Sale> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @ForeignKey(() => Contact)
  @Column({ allowNull: true })
  contactId: number;

  @BelongsTo(() => Contact)
  contact: Contact;

  @ForeignKey(() => User)
  @Column
  userId: number;

  @BelongsTo(() => User)
  user: User;

  // "rascunho" | "fechada" | "cancelada"
  @Default("rascunho")
  @Column(DataType.STRING)
  status: string;

  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  totalValue: number;

  /** Desconto global em reais (não percentual). */
  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  discount: number;

  @Column(DataType.TEXT)
  notes: string;

  @Column(DataType.DATE)
  closedAt: Date;

  @HasMany(() => SaleItem)
  items: SaleItem[];

  @HasMany(() => SalePayment)
  payments: SalePayment[];

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default Sale;
