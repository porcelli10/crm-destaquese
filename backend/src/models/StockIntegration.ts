import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  AutoIncrement,
  ForeignKey,
  BelongsTo,
  Default,
  DataType
} from "sequelize-typescript";

import Company from "./Company";

/**
 * De onde o estoque desta empresa vem, quando não é digitado aqui.
 *
 * O `token` NUNCA sai por API, nem para admin: quem o tiver lê o cadastro
 * inteiro da loja e emite nota no sistema dela. A tela recebe só `hasToken`.
 * Mesma regra do `MetaConversionConfig`.
 */
@Table({ tableName: "StockIntegrations" })
class StockIntegration extends Model<StockIntegration> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @Default("minhalojaconectada")
  @Column(DataType.STRING)
  provider: string;

  @Column(DataType.STRING)
  baseUrl: string;

  @Column(DataType.TEXT)
  token: string;

  @Default(true)
  @Column
  active: boolean;

  @Default(true)
  @Column
  updatePrices: boolean;

  @Default(true)
  @Column
  createMissing: boolean;

  @Column
  lastSyncAt: Date;

  @Column(DataType.TEXT)
  lastError: string;

  @Column(DataType.TEXT)
  lastResult: string;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default StockIntegration;
