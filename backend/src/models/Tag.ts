import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  AutoIncrement,
  BelongsToMany,
  ForeignKey,
  BelongsTo,
  HasMany,
  Default
} from "sequelize-typescript";
import Company from "./Company";
import Pipeline from "./Pipeline";
import Ticket from "./Ticket";
import TicketTag from "./TicketTag";

@Table
class Tag extends Model<Tag> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @Column
  name: string;

  @Column
  color: string;

  @HasMany(() => TicketTag)
  ticketTags: TicketTag[];

  @BelongsToMany(() => Ticket, () => TicketTag)
  tickets: Ticket[];

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;

  @Column
  kanban: number;

  /**
   * O que a coluna SIGNIFICA para os relatórios (09/10/2026):
   * 'scheduled' | 'no_show' | 'closed' | 'lost' | null. Declarado pela pessoa
   * na tela do Kanban; tem precedência sobre o nome. Ver helpers/papelDaColuna.
   */
  @Column
  papel: string | null;

  // Posição da coluna no pipeline do Kanban (ordenação)
  @Default(0)
  @Column
  position: number;

  /**
   * De qual funil é esta coluna. Só faz sentido em coluna de Kanban: etiqueta
   * comum de contato não pertence a quadro nenhum, e fica com nulo.
   */
  @ForeignKey(() => Pipeline)
  @Column
  pipelineId: number | null;

  @BelongsTo(() => Pipeline, "pipelineId")
  pipeline: Pipeline;

  /**
   * Card nesta coluna NÃO despausa o agente de IA, de forma nenhuma — só ao
   * sair dela.
   *
   * Enquanto o card estiver aqui, os três caminhos que retomam o agente ficam
   * suprimidos: `ticket.returned` (devolver para a fila), `ticket.closed`
   * (finalizar) e a ação "Retomar o agente de IA" de uma automação. O job que
   * despausa por inatividade também pula estes atendimentos.
   *
   * É a generalização do que a coluna **Suporte** já fazia cravado pelo nome
   * (`paraFilaDeSuporte`): mandar para lá é pedir uma PESSOA, e acordar o robô
   * para responder por cima de uma fila humana é o oposto do pedido. Serve a
   * qualquer coluna de atendimento humano — "Negociação", "Financeiro",
   * "Aguardando técnico".
   *
   * Só faz sentido em coluna de Kanban; etiqueta comum de contato fica `false`
   * e ninguém pergunta por ela.
   */
  @Default(false)
  @Column
  manterAgentePausado: boolean;
}

export default Tag;
