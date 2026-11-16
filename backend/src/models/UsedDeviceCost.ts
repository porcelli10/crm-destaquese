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
import UsedDevice from "./UsedDevice";

/**
 * Um gasto com o aparelho antes da revenda. `kind = "estoque"` é peça baixada
 * do estoque (custo = médio da peça no instante da baixa, fotografado aqui);
 * `"avulso"` é o que foi pago fora (assistência de terceiro, peça avulsa).
 */
@Table({ tableName: "UsedDeviceCosts" })
class UsedDeviceCost extends Model<UsedDeviceCost> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @ForeignKey(() => UsedDevice)
  @Column
  usedDeviceId: number;

  @BelongsTo(() => UsedDevice)
  usedDevice: UsedDevice;

  @Default("avulso")
  @Column(DataType.STRING)
  kind: string;

  @ForeignKey(() => Product)
  @Column
  productId: number | null;

  @BelongsTo(() => Product)
  product: Product;

  @Column(DataType.STRING)
  description: string;

  @Default(1)
  @Column(DataType.DECIMAL(10, 2))
  quantity: number;

  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  unitCost: number;

  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  totalCost: number;

  @Column
  financialEntryId: number | null;

  @ForeignKey(() => User)
  @Column
  userId: number | null;

  @BelongsTo(() => User)
  user: User;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default UsedDeviceCost;
