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
  AllowNull,
  Unique,
  DataType
} from "sequelize-typescript";

import Company from "./Company";
import Whatsapp from "./Whatsapp";
import User from "./User";

/**
 * Token de API da empresa, criado na aba API do painel.
 *
 * Ver a migration `20260915190000-create-api-tokens`. **Só o hash fica aqui**
 * — o token em claro aparece uma vez, na criação, e nunca mais.
 */
@Table({ tableName: "ApiTokens" })
class ApiToken extends Model<ApiToken> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @AllowNull(false)
  @Column(DataType.STRING)
  name: string;

  @Unique
  @AllowNull(false)
  @Column(DataType.STRING(64))
  tokenHash: string;

  @AllowNull(false)
  @Column(DataType.STRING(16))
  prefix: string;

  @ForeignKey(() => Whatsapp)
  @Column
  whatsappId: number | null;

  @BelongsTo(() => Whatsapp)
  whatsapp: Whatsapp;

  @ForeignKey(() => User)
  @Column
  createdBy: number | null;

  @BelongsTo(() => User, "createdBy")
  creator: User;

  @Column(DataType.DATE)
  lastUsedAt: Date | null;

  @Column(DataType.DATE)
  revokedAt: Date | null;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default ApiToken;
