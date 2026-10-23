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
import Whatsapp from "./Whatsapp";

/**
 * A mídia do cabeçalho de um template aprovado.
 *
 * Ver a migration `20260926120000-create-template-media` para o porquê de
 * existir (a amostra enviada à Meta não é recuperável) e de a chave ser
 * conexão + nome + idioma.
 */
@Table({ tableName: "TemplateMedias" })
class TemplateMedia extends Model<TemplateMedia> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @ForeignKey(() => Whatsapp)
  @Column
  whatsappId: number;

  @BelongsTo(() => Whatsapp)
  whatsapp: Whatsapp;

  @Column
  templateName: string;

  @Default("pt_BR")
  @Column
  language: string;

  /** `IMAGE` | `VIDEO` | `DOCUMENT` */
  @Column
  format: string;

  /**
   * Só o nome do arquivo em `public/` — a URL é montada na leitura, como em
   * `Message.mediaUrl`, porque o host do backend difere entre as duas VPS.
   */
  @Column
  fileName: string;

  /**
   * NULO = cabeçalho de um template comum; 0..9 = o card daquela posição num
   * template de carrossel. Ver a migration `add-card-index-to-template-media`.
   */
  @Column
  cardIndex: number | null;

  /** A URL pública do arquivo, montada na hora (não gravada). */
  get mediaUrl(): string {
    const nome = this.getDataValue("fileName");
    return nome ? `${process.env.BACKEND_URL}/public/${nome}` : "";
  }

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default TemplateMedia;
