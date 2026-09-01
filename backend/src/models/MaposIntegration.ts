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
  Default
} from "sequelize-typescript";
import Company from "./Company";

/** A conta da loja no InforOS (MapOS). Uma por empresa. */
@Table({ tableName: "MaposIntegrations" })
class MaposIntegration extends Model<MaposIntegration> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  /** o endereco que o lojista digita, sem barra no fim */
  @Column
  baseUrl: string;

  @Column
  email: string;

  /** nunca sai por API — a tela recebe so `hasPassword` */
  @Column
  password: string;

  @Default(true)
  @Column
  active: boolean;

  @Column
  lastError: string;

  @Column
  lastCheckedAt: Date;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default MaposIntegration;
