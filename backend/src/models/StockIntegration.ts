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

  /**
   * O token de ENTRADA: quem chama o CRM para empurrar estoque manda este.
   *
   * Direção oposta à do `token` acima, e por isso a regra de exposição é a
   * oposta também — este é emitido AQUI e precisa ser copiado para dentro do
   * sistema que envia, então a tela mostra o valor. Ver a migration para o
   * porquê de serem duas colunas e não uma.
   */
  @Column(DataType.STRING)
  inboundToken: string;

  /** Login do Nex da loja. O CRM usa para puxar o estoque direto do sistema. */
  @Column(DataType.STRING)
  nexEmail: string;

  /**
   * Senha do Nex, CIFRADA (ver `segredoDeIntegracao`). Nunca sai por API — a
   * tela recebe só `hasNexPassword`. É o login inteiro do lojista, não uma
   * chave escopada como o `token`.
   */
  @Column(DataType.TEXT)
  nexPassword: string;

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
