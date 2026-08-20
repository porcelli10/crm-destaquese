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
  AllowNull
} from "sequelize-typescript";
import Company from "./Company";
import Whatsapp from "./Whatsapp";

/**
 * Um destino do webhook de automação (IA).
 *
 * `whatsappId` nulo = vale para TODAS as conexões da empresa — o comportamento
 * do campo único que existia antes. Preenchido, vale só para aquela conexão, e
 * é isso que permite dois agentes diferentes num cliente com duas conexões sem
 * um pausar o contato do outro.
 *
 * Ver a migration `20260820200000-create-automation-webhooks` para o porquê do
 * `onDelete: CASCADE` no `whatsappId` (com `SET NULL`, apagar uma conexão
 * transformaria o webhook dela num webhook global, calado).
 */
@Table({ tableName: "AutomationWebhooks" })
class AutomationWebhook extends Model<AutomationWebhook> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @Column(DataType.TEXT)
  url: string;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @AllowNull(true)
  @ForeignKey(() => Whatsapp)
  @Column
  whatsappId: number | null;

  @BelongsTo(() => Whatsapp)
  whatsapp: Whatsapp;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default AutomationWebhook;
