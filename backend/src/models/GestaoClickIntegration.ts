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

/** A conta da loja no GestãoClick. Uma por empresa. */
@Table({ tableName: "GestaoClickIntegrations" })
class GestaoClickIntegration extends Model<GestaoClickIntegration> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  /** a base da API, sem barra no fim */
  @Column
  baseUrl: string;

  @Column
  accessToken: string;

  /** cifrado (`segredoDeIntegracao`); nunca sai por API */
  @Column(DataType.TEXT)
  secretToken: string;

  @Default(true)
  @Column
  active: boolean;

  /** cadastrar todo lead novo como cliente no GestãoClick */
  @Default(false)
  @Column
  cadastrarLeads: boolean;

  @Column
  lastError: string;

  @Column
  lastCheckedAt: Date;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default GestaoClickIntegration;
