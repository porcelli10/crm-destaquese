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
  AllowNull,
  Unique,
  DataType
} from "sequelize-typescript";

import Company from "./Company";

/**
 * O ntfy da empresa — ver a migration `20260902160000`.
 *
 * **Nem o `token` nem o `topic` saem por API para quem não é admin**: no
 * ntfy.sh público o nome do tópico é a senha, e quem o tem lê todo número que
 * a loja despachar.
 */
@Table({ tableName: "NtfyIntegrations" })
class NtfyIntegration extends Model<NtfyIntegration> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @Unique
  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @Default("https://ntfy.sh")
  @AllowNull(false)
  @Column(DataType.STRING)
  serverUrl: string;

  @AllowNull(false)
  @Column(DataType.STRING)
  topic: string;

  @Column(DataType.TEXT)
  token: string | null;

  @Default(true)
  @AllowNull(false)
  @Column
  active: boolean;

  @Column(DataType.TEXT)
  lastError: string | null;

  @Column(DataType.DATE)
  lastCheckedAt: Date | null;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default NtfyIntegration;
