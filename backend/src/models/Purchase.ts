import {
  Table, Column, CreatedAt, UpdatedAt, Model, PrimaryKey, AutoIncrement,
  DataType, ForeignKey, BelongsTo, HasMany, Default
} from "sequelize-typescript";
import Company from "./Company";
import Supplier from "./Supplier";
import User from "./User";
import PurchaseItem from "./PurchaseItem";

/**
 * Entrada de mercadoria. Só o status "recebida" mexe no estoque — rascunho é
 * a lista do que se pretende comprar.
 */
@Table({ tableName: "Purchases" })
class Purchase extends Model<Purchase> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @ForeignKey(() => Supplier)
  @Column
  supplierId: number;

  @BelongsTo(() => Supplier)
  supplier: Supplier;

  @Column(DataType.STRING)
  invoiceNumber: string;

  // "rascunho" | "recebida"
  @Default("rascunho")
  @Column(DataType.STRING)
  status: string;

  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  freight: number;

  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  totalValue: number;

  @Column(DataType.DATE)
  receivedAt: Date;

  @Column(DataType.TEXT)
  notes: string;

  @ForeignKey(() => User)
  @Column
  userId: number;

  @BelongsTo(() => User)
  user: User;

  @HasMany(() => PurchaseItem)
  items: PurchaseItem[];

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default Purchase;
