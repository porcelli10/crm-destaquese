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
import MetaCredential from "./MetaCredential";

/**
 * Conta de anúncios da Meta vinculada a uma empresa do CRM.
 *
 * `companyId` é de quem CONSOME os números — é por ele que o relatório filtra.
 * Pode ser diferente do `companyId` da credencial: é exatamente o caso da
 * Destaque-se rodando anúncios para os clientes com um token só.
 */
@Table({ tableName: "MetaAdAccounts" })
class MetaAdAccount extends Model<MetaAdAccount> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @ForeignKey(() => MetaCredential)
  @Column
  credentialId: number;

  @BelongsTo(() => MetaCredential)
  credential: MetaCredential;

  // "act_123456789", como a Meta devolve.
  @Column
  adAccountId: string;

  @Column
  name: string;

  @Column
  currency: string;

  @Default(true)
  @Column
  active: boolean;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default MetaAdAccount;
