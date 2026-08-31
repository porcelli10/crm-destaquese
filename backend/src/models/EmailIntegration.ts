import {
  Table, Column, CreatedAt, UpdatedAt, Model, PrimaryKey, AutoIncrement,
  DataType, ForeignKey, BelongsTo, Default
} from "sequelize-typescript";
import Company from "./Company";

/**
 * A conta de e-mail do próprio cliente (BYOA). Ver a migration para o desenho.
 *
 * A `password` **nunca sai por API** — quem monta a resposta é o `paraTela` do
 * `EmailIntegrationService`, que expõe só `hasPassword`.
 */
@Table({ tableName: "EmailIntegrations" })
class EmailIntegration extends Model<EmailIntegration> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @Default("smtp")
  @Column(DataType.STRING)
  provider: string;

  @Column(DataType.STRING)
  host: string;

  @Column(DataType.INTEGER)
  port: number;

  @Default(false)
  @Column(DataType.BOOLEAN)
  secure: boolean;

  @Column(DataType.STRING)
  username: string;

  @Column(DataType.TEXT)
  password: string;

  @Column(DataType.STRING)
  fromEmail: string;

  @Column(DataType.STRING)
  fromName: string;

  @Column(DataType.STRING)
  replyTo: string;

  @Default(true)
  @Column(DataType.BOOLEAN)
  active: boolean;

  @Column(DataType.TEXT)
  lastError: string;

  @Column(DataType.DATE)
  lastCheckedAt: Date;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default EmailIntegration;
