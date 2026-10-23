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
import type { RegrasDaOs } from "../helpers/gestaoClick";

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

  /** o agente pode abrir O.S. (e cadastrar o cliente) no GestãoClick */
  @Default(false)
  @Column
  abrirOs: boolean;

  /** a situação em que a O.S. aberta pelo agente nasce (id do GestãoClick) */
  @Column
  osSituacaoInicialId: string;

  /** o funcionário que aparece como vendedor na O.S. aberta pelo agente */
  @Column
  osVendedorId: string;

  /** situação por caso, canal, centro de custo, entrega, fotos, preço (ver `RegrasDaOs`) */
  @Column(DataType.JSONB)
  osRegras: RegrasDaOs | null;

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
