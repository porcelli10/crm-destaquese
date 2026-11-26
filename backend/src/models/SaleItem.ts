import {
  Table, Column, CreatedAt, UpdatedAt, Model, PrimaryKey, AutoIncrement,
  DataType, ForeignKey, BelongsTo, Default
} from "sequelize-typescript";
import Sale from "./Sale";
import Product from "./Product";

@Table({ tableName: "SaleItems" })
class SaleItem extends Model<SaleItem> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Sale)
  @Column
  saleId: number;

  @BelongsTo(() => Sale)
  sale: Sale;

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
  unitPrice: number;

  /** Desconto unitário em reais. */
  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  discount: number;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default SaleItem;
