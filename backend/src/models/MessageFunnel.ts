import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  ForeignKey,
  BelongsTo,
  HasMany,
  AutoIncrement,
  DataType,
  Default
} from "sequelize-typescript";

import Company from "./Company";
import MessageFunnelStep from "./MessageFunnelStep";

/**
 * Um funil de mensagens: sequência nomeada, cadastrada uma vez e usada em
 * quantas colunas do Kanban a empresa quiser.
 *
 * Ver a migration `20260902170100-create-message-funnels` para o porquê de ele
 * ser entidade própria em vez de passos dentro do JSON da automação.
 */
@Table({ tableName: "MessageFunnels" })
class MessageFunnel extends Model<MessageFunnel> {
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
  name: string;

  @Column(DataType.TEXT)
  description: string;

  @Default(true)
  @Column
  active: boolean;

  /** Ver a migration: nasce ligado, e o padrão é a decisão. */
  @Default(true)
  @Column
  stopOnReply: boolean;

  @HasMany(() => MessageFunnelStep)
  steps: MessageFunnelStep[];

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default MessageFunnel;
