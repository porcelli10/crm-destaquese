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
 * Autorização de leitura da agenda do Google, uma por empresa.
 *
 * `refreshToken` é a credencial de verdade — não vence sozinho e dá acesso
 * contínuo à agenda de um terceiro. Ele NUNCA sai por API; qualquer rota que
 * devolva esta entidade tem de filtrá-lo (mesma regra do MetaCredential).
 *
 * `accessToken` é só cache: vale ~1h e é regerado a partir do refresh.
 */
@Table({ tableName: "GoogleCredentials" })
class GoogleCredential extends Model<GoogleCredential> {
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
  googleEmail: string;

  @Column(DataType.TEXT)
  refreshToken: string;

  @Column(DataType.TEXT)
  accessToken: string;

  @Column
  expiresAt: Date;

  @Default("primary")
  @Column
  calendarId: string;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default GoogleCredential;
