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

  /** "Identificador" da chave da SmartPOS (`X-Api-Key-Id`). Não é segredo. */
  @Column(DataType.STRING)
  apiKeyId: string;

  /**
   * Segredo da chave da SmartPOS (`X-Api-Key-Secret`), CIFRADO. Dá acesso
   * total à conta da loja lá; nunca sai por API — a tela recebe só
   * `hasApiKeySecret`.
   */
  @Column(DataType.TEXT)
  apiKeySecret: string;

  @Default(true)
  @Column
  active: boolean;

  @Default(true)
  @Column
  updatePrices: boolean;

  @Default(true)
  @Column
  createMissing: boolean;

  /**
   * Sobrescreve o NOME (e a lista de modelos extraída dele) com o da origem.
   * Desligado por padrão: só para loja onde ninguém cura nome no CRM e a
   * origem é a única verdade (ver a migration de 2026-08-27).
   */
  @Default(false)
  @Column
  updateNames: boolean;

  /**
   * Grupos (categorias) da origem cujo SALDO é de verdade. Os produtos desses
   * grupos trazem a quantidade e ficam `tracksStock = true`; os outros ficam
   * `false` (peça por encomenda). `null` = desligado. Ver a migration de
   * 2026-11-09. Hoje só o GestãoClick lê.
   */
  @Column(DataType.JSONB)
  stockGroups: string[] | null;

  /**
   * Códigos internos da origem (GestãoClick: `codigo_interno`) cujo saldo é de
   * verdade — somam-se aos grupos de `stockGroups`. `null` = desligado. Ver a
   * migration `20261109200000`.
   */
  @Column(DataType.JSONB)
  stockCodes: string[] | null;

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
