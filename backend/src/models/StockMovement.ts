import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  AutoIncrement,
  DataType,
  ForeignKey,
  BelongsTo,
  Default
} from "sequelize-typescript";
import Company from "./Company";
import Product from "./Product";
import User from "./User";
import ServiceOrder from "./ServiceOrder";
import Purchase from "./Purchase";
import Sale from "./Sale";

/**
 * Uma linha do razão do estoque. Ver a migration para o desenho.
 *
 * `quantity` é sempre positiva; a direção vem do `type`.
 */
@Table({ tableName: "StockMovements" })
class StockMovement extends Model<StockMovement> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @ForeignKey(() => Product)
  @Column
  productId: number;

  @BelongsTo(() => Product)
  product: Product;

  // "entrada" | "saida" | "ajuste"
  @Column(DataType.STRING)
  type: string;

  @Column(DataType.DECIMAL(10, 2))
  quantity: number;

  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  balanceAfter: number;

  @Column(DataType.DECIMAL(10, 2))
  unitCost: number;

  @Column(DataType.STRING)
  reason: string;

  @ForeignKey(() => User)
  @Column
  userId: number;

  @BelongsTo(() => User)
  user: User;

  @ForeignKey(() => ServiceOrder)
  @Column
  serviceOrderId: number;

  @BelongsTo(() => ServiceOrder)
  serviceOrder: ServiceOrder;

  @ForeignKey(() => Purchase)
  @Column
  purchaseId: number;

  @BelongsTo(() => Purchase)
  purchase: Purchase;

  @ForeignKey(() => Sale)
  @Column
  saleId: number;

  @BelongsTo(() => Sale)
  sale: Sale;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default StockMovement;
