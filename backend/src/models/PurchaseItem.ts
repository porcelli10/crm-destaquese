import {
  Table, Column, CreatedAt, UpdatedAt, Model, PrimaryKey, AutoIncrement,
  DataType, ForeignKey, BelongsTo, Default
} from "sequelize-typescript";
import Purchase from "./Purchase";
import Product from "./Product";

@Table({ tableName: "PurchaseItems" })
class PurchaseItem extends Model<PurchaseItem> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Purchase)
  @Column
  purchaseId: number;

  @BelongsTo(() => Purchase)
  purchase: Purchase;

  // Obrigatório: comprar é dar entrada, e não há entrada fora do catálogo.
  @ForeignKey(() => Product)
  @Column
  productId: number;

  @BelongsTo(() => Product)
  product: Product;

  @Default(1)
  @Column(DataType.DECIMAL(10, 2))
  quantity: number;

  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  unitCost: number;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default PurchaseItem;
