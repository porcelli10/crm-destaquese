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
import ServiceOrder from "./ServiceOrder";
import Product from "./Product";

@Table({ tableName: "ServiceOrderItems" })
class ServiceOrderItem extends Model<ServiceOrderItem> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => ServiceOrder)
  @Column
  serviceOrderId: number;

  @BelongsTo(() => ServiceOrder)
  serviceOrder: ServiceOrder;

  /**
   * Vínculo opcional com o catálogo. Sem ele o item é texto livre, como
   * sempre foi — e a baixa automática de estoque só olha os que TÊM produto.
   */
  @ForeignKey(() => Product)
  @Column
  productId: number;

  @BelongsTo(() => Product)
  product: Product;

  @Column(DataType.STRING)
  description: string;

  // "peca" | "servico"
  @Default("servico")
  @Column(DataType.STRING)
  type: string;

  @Default(1)
  @Column(DataType.DECIMAL(10, 2))
  quantity: number;

  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  unitPrice: number;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default ServiceOrderItem;
