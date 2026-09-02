import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  ForeignKey,
  BelongsTo,
  AutoIncrement,
  DataType,
  Default
} from "sequelize-typescript";

import Company from "./Company";

/**
 * Um arquivo da biblioteca de mídia da empresa.
 *
 * A coluna guarda **só o nome do arquivo** em `public/`; quem monta a URL é o
 * getter, exatamente como `Messages.mediaUrl` e `Users.profilePicUrl`. Gravar
 * a URL pronta amarraria a linha ao host, e a mídia de todo mundo quebraria
 * junto no dia em que o domínio do backend mudasse — inclusive na segunda VPS,
 * que serve o mesmo código.
 */
@Table({ tableName: "MediaAssets" })
class MediaAsset extends Model<MediaAsset> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  /** Como a pessoa reconhece o arquivo no seletor. */
  @Column
  name: string;

  /**
   * O nome do arquivo em `public/`, e a URL montada a partir dele.
   *
   * O valor cru continua acessível por `getDataValue("fileName")` — é ele que
   * o envio precisa, porque o sender lê do DISCO e não da rede.
   */
  @Column(DataType.STRING)
  get fileName(): string | null {
    const arquivo = this.getDataValue("fileName");

    if (!arquivo) return null;

    return `${process.env.BACKEND_URL}/public/${arquivo}`;
  }

  /** `image` | `audio` | `video` | `document`. */
  @Column
  mediaType: string;

  @Column
  mimetype: string;

  @Default(0)
  @Column
  size: number;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default MediaAsset;
