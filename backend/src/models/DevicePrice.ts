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
  BelongsTo
} from "sequelize-typescript";
import Company from "./Company";

/**
 * Tabela de preços de aparelhos da loja (2026-12-03, Fast Buy Cell).
 *
 * `kind`: "seminovo" | "lacrado" = preço de venda de REFERÊNCIA por modelo
 * (sugerido ao cadastrar o aparelho); "troca" = quanto a loja paga pelo
 * aparelho do cliente. Não é estoque. Ver a migration `20261203180000`.
 */
@Table({ tableName: "DevicePrices" })
class DevicePrice extends Model<DevicePrice> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @Column(DataType.STRING)
  kind: string;

  @Column(DataType.STRING)
  model: string;

  @Column(DataType.STRING)
  capacity: string | null;

  @Column(DataType.STRING)
  color: string | null;

  @Column(DataType.DECIMAL(10, 2))
  price: number;

  @Column(DataType.INTEGER)
  position: number;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default DevicePrice;
