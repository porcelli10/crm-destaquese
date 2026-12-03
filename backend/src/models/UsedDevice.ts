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
  HasMany,
  Default
} from "sequelize-typescript";
import Company from "./Company";
import Contact from "./Contact";
import User from "./User";
import UsedDeviceCost from "./UsedDeviceCost";
import UsedDevicePhoto from "./UsedDevicePhoto";

/**
 * Aparelho usado comprado pela loja para revenda — uma linha por aparelho
 * físico e por passagem pela loja. Ver a migration `20261116120000`.
 *
 * `purchasePrice` é o custo BASE; o custo total é ele mais a soma de
 * `costs`. Nenhum dos dois sai no termo de venda entregue ao cliente.
 */
@Table({ tableName: "UsedDevices" })
class UsedDevice extends Model<UsedDevice> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @Column
  number: number;

  // "disponivel" | "vendido" | "cancelado"
  @Default("disponivel")
  @Column(DataType.STRING)
  status: string;

  @Column(DataType.STRING)
  brand: string;

  @Column(DataType.STRING)
  model: string;

  @Column(DataType.STRING)
  capacity: string;

  @Column(DataType.STRING)
  color: string;

  @Column(DataType.STRING)
  imei1: string;

  @Column(DataType.STRING)
  imei2: string;

  @Column(DataType.INTEGER)
  batteryHealth: number | null;

  /** celular | tablet | notebook | relogio | outro (helpers/aparelhoUsado). */
  @Column(DataType.STRING)
  deviceType: string;

  /** Ciclos de bateria (notebook). */
  @Column(DataType.INTEGER)
  batteryCycles: number | null;

  /** JSON: lista de chaves ("caixa", "carregador", "nota_fiscal"). */
  @Column(DataType.TEXT)
  accessories: string;

  @Column(DataType.STRING)
  accessoriesOther: string;

  /** JSON: { marcasDeUso, tela, cameras, biometria }. */
  @Column(DataType.TEXT)
  conditions: string;

  @Column(DataType.TEXT)
  technicalNote: string;

  @Column(DataType.TEXT)
  notes: string;

  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  purchasePrice: number;

  @Column(DataType.DATE)
  purchasedAt: Date;

  @Column(DataType.STRING)
  sellerName: string;

  @Column(DataType.STRING)
  sellerDocument: string;

  @Column(DataType.STRING)
  sellerRg: string;

  @Column(DataType.STRING)
  sellerPhone: string;

  @Column(DataType.TEXT)
  sellerAddress: string;

  @ForeignKey(() => Contact)
  @Column
  sellerContactId: number | null;

  @BelongsTo(() => Contact, "sellerContactId")
  sellerContact: Contact;

  @Column
  purchaseEntryId: number | null;

  @ForeignKey(() => User)
  @Column
  userId: number | null;

  @BelongsTo(() => User, "userId")
  user: User;

  @Column(DataType.DECIMAL(10, 2))
  askingPrice: number | null;

  @Column(DataType.DECIMAL(10, 2))
  salePrice: number | null;

  @Column(DataType.DATE)
  soldAt: Date | null;

  @Column(DataType.STRING)
  buyerName: string;

  @Column(DataType.STRING)
  buyerDocument: string;

  @Column(DataType.STRING)
  buyerRg: string;

  @Column(DataType.STRING)
  buyerPhone: string;

  @Column(DataType.TEXT)
  buyerAddress: string;

  @ForeignKey(() => Contact)
  @Column
  buyerContactId: number | null;

  @BelongsTo(() => Contact, "buyerContactId")
  buyerContact: Contact;

  @Column(DataType.STRING)
  salePaymentMethod: string;

  /** JSON: lista de chaves ("caixa", "carregador"). */
  @Column(DataType.TEXT)
  saleAccessories: string;

  @Column(DataType.INTEGER)
  warrantyDays: number | null;

  /** "usado" | "novo" (2026-12-03). Novo dispensa vendedor e IMEI. */
  @Default("usado")
  @Column(DataType.STRING)
  condition: string;

  /** Garantia escolhida no cadastro; sugerida na venda. */
  @Column(DataType.INTEGER)
  warrantyPlanDays: number | null;

  /** Texto da garantia no termo (ex.: "1 ano de garantia Apple"). */
  @Column(DataType.TEXT)
  warrantyNote: string | null;

  @Column
  saleEntryId: number | null;

  @ForeignKey(() => User)
  @Column
  soldByUserId: number | null;

  @BelongsTo(() => User, "soldByUserId")
  soldBy: User;

  @HasMany(() => UsedDeviceCost)
  costs: UsedDeviceCost[];

  @HasMany(() => UsedDevicePhoto)
  photos: UsedDevicePhoto[];

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default UsedDevice;
