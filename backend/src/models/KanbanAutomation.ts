import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  AutoIncrement,
  DataType,
  ForeignKey,
  BelongsTo,
  Default
} from "sequelize-typescript";
import Company from "./Company";
import Pipeline from "./Pipeline";
import Tag from "./Tag";

@Table({ tableName: "KanbanAutomations" })
class KanbanAutomation extends Model<KanbanAutomation> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  // Coluna do Kanban à qual a automação pertence. NULO = a raia "Em aberto"
  // do funil em `pipelineId` (a raia não é etiqueta).
  @ForeignKey(() => Tag)
  @Column
  tagId: number | null;

  @BelongsTo(() => Tag)
  tag: Tag;

  @ForeignKey(() => Pipeline)
  @Column
  pipelineId: number | null;

  @BelongsTo(() => Pipeline)
  pipeline: Pipeline;

  @Column
  name: string;

  @Column(DataType.TEXT)
  description: string;

  // JSON: array de gatilhos [{ type, ...config }]
  @Column(DataType.TEXT)
  triggers: string;

  // JSON: array de ações [{ type, ...config }] (executadas em ordem)
  @Column(DataType.TEXT)
  actions: string;

  // JSON: { intervalSeconds, respectBusinessHours, retroactive }
  @Column(DataType.TEXT)
  settings: string;

  /*
   * Desde quando a regra de "tempo na coluna" vale.
   *
   * O card só alerta se ESTOURAR o prazo depois desta data — é o que mantém o
   * passivo quieto quando alguém cria a regra numa coluna que já tem cards
   * velhos (92% deles têm mais de 24h). Ver `prazoDaColuna.janelaDoAlerta`.
   *
   * Coluna, e não uma chave em `settings`: o builder reescreve o `settings`
   * inteiro a cada Salvar.
   */
  @Column(DataType.DATE)
  alertaValidoDesde: Date | null;

  // ---- Legado (compatibilidade com automações simples) ----
  // "on_enter" | "idle"
  @Column(DataType.STRING)
  trigger: string;

  // "message" | "template" | "webhook" | "move"
  @Column(DataType.STRING)
  action: string;

  // JSON com parâmetros da ação (body, templateName, languageCode, webhookUrl,
  // idleDays, targetTagId, ...)
  @Column(DataType.TEXT)
  config: string;

  @Default(true)
  @Column
  active: boolean;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default KanbanAutomation;
