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
  HasMany,
  DataType
} from "sequelize-typescript";

import Company from "./Company";
import MetaAdAccount from "./MetaAdAccount";

/**
 * Token de acesso à Meta, por empresa.
 *
 * `companyId` é de quem AUTORIZOU — pode ser o próprio cliente ou a
 * Destaque-se autorizando em nome dele. As contas de anúncios que este token
 * enxerga ficam em `MetaAdAccounts`, cada uma apontando para a empresa que
 * consome os números.
 *
 * O `accessToken` NUNCA sai por API. Ele dá acesso à conta de anúncios de
 * terceiro; qualquer rota que devolva esta entidade precisa filtrá-lo.
 */
@Table({ tableName: "MetaCredentials" })
class MetaCredential extends Model<MetaCredential> {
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
  label: string;

  @Column(DataType.TEXT)
  accessToken: string;

  // Nulo em token de usuário de sistema, que não vence.
  @Column
  expiresAt: Date;

  @Column
  metaUserId: string;

  // Permissões do token, separadas por vírgula, como a Meta respondeu no
  // debug_token. É o que diz se esta conexão consegue enviar conversões.
  @Column(DataType.TEXT)
  scopes: string;

  @HasMany(() => MetaAdAccount)
  adAccounts: MetaAdAccount[];

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default MetaCredential;
