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
  Default,
  AllowNull,
  DataType
} from "sequelize-typescript";
import Company from "./Company";
import Tag from "./Tag";

/**
 * Um funil do Kanban. Uma empresa pode ter vários — vendas, assistência, um
 * por conexão — e cada card vive em UM deles por vez.
 *
 * O PADRÃO da empresa é o de menor `position`. Não há coluna `isDefault` de
 * propósito: ela seria um segundo estado a manter coerente, capaz de produzir
 * dois padrões ao mesmo tempo ou nenhum — o que a posição não sabe fazer.
 */
@Table
class Pipeline extends Model<Pipeline> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @Column
  name: string;

  @Default(0)
  @Column
  position: number;

  /**
   * A coluna que fecha o negócio: lançar o valor do card move para ela e
   * devolve a conversão à Meta e ao Google.
   *
   * Era `Settings.kanbanClosedTagId`, uma por EMPRESA. Com dois funis, o
   * "Fechado" do funil de vendas não é o "Serviço finalizado" da assistência.
   */
  @AllowNull
  @ForeignKey(() => Tag)
  @Column
  closedTagId: number | null;

  @BelongsTo(() => Tag)
  closedTag: Tag;

  /**
   * A raia "Em aberto" deste funil, com nome e cor próprios. NULO = o padrão
   * da tela. Ela continua não sendo etiqueta (`tagId` nulo em toda parte);
   * ver a migration `20260915200000-raia-padrao-editavel`.
   */
  @AllowNull
  @Column(DataType.STRING)
  defaultLaneName: string | null;

  @AllowNull
  @Column(DataType.STRING)
  defaultLaneColor: string | null;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  /** As colunas deste funil, na ordem em que aparecem no quadro. */
  @HasMany(() => Tag, "pipelineId")
  tags: Tag[];

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default Pipeline;
