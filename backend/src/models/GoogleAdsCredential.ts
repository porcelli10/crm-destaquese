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
  DataType,
  Default
} from "sequelize-typescript";

import Company from "./Company";

/**
 * A ligação com o Google Ads da empresa.
 *
 * O `refreshToken` NUNCA sai por API — a tela recebe só um booleano. Ele
 * escreve conversões na conta de anúncios do cliente, e conversão falsa não se
 * apaga: já entrou na otimização da campanha.
 */
@Table({ tableName: "GoogleAdsCredentials" })
class GoogleAdsCredential extends Model<GoogleAdsCredential> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @Column(DataType.TEXT)
  refreshToken: string;

  // Só dígitos: o Google mostra "123-456-7890" e a API recusa o hífen.
  @Column
  customerId: string;

  // A conta gerenciadora (MCC), quando houver. Vai no cabeçalho
  // `login-customer-id` — sem ela, conta gerenciada dá PERMISSION_DENIED
  // mesmo com o token certo.
  @Column
  loginCustomerId: string;

  @Column
  conversionActionId: string;

  @Column
  conversionActionName: string;

  @Default("BRL")
  @Column
  currencyCode: string;

  @Default(true)
  @Column
  active: boolean;

  @Column
  lastEventAt: Date;

  @Column(DataType.TEXT)
  lastError: string;

  /** Número do último envio na Data Manager API (assíncrona). */
  @Column
  lastRequestId: string;

  /** O que a última conferência desse envio disse (status + motivo). */
  @Column(DataType.TEXT)
  lastRequestStatus: string;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default GoogleAdsCredential;
