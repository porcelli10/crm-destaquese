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
  Default,
  BeforeCreate,
  BelongsToMany,
  AllowNull, DataType
} from "sequelize-typescript";
import { v4 as uuidv4 } from "uuid";

import Contact from "./Contact";
import Message from "./Message";
import Queue from "./Queue";
import User from "./User";
import Whatsapp from "./Whatsapp";
import Company from "./Company";
import QueueOption from "./QueueOption";
import Tag from "./Tag";
import TicketTag from "./TicketTag";
import QueueIntegrations from "./QueueIntegrations";
import Prompt from "./Prompt";
import TicketCloseReason from "./TicketCloseReason";
import Pipeline from "./Pipeline";

@Table
class Ticket extends Model<Ticket> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @Column({ defaultValue: "pending" })
  status: string;

  @Column
  unreadMessages: number;

  @Column
  lastMessage: string;

  /**
   * Quem falou por último: `false` = o cliente, e ninguém respondeu ainda.
   *
   * NULO é "não se sabe" — atendimento sem mensagem nenhuma, ou anterior ao
   * backfill. Quem lê NÃO pode tratar nulo como `false`: seria afirmar que
   * um cliente está esperando sem nada dizer isso.
   *
   * Mantida no `CreateMessageService`, o gargalo único por onde passa toda
   * mensagem AO VIVO. O histórico importado (Coexistência e CSV) grava por
   * fora de propósito: conversa de seis meses atrás não deixa ninguém
   * esperando resposta hoje.
   */
  @Column
  lastMessageFromMe: boolean;

  /**
   * Quando a conversa foi aberta com o cliente esperando resposta. Passado o
   * prazo sem resposta, o badge de não lida volta (`ReacenderNaoLidaService`).
   */
  @Column(DataType.DATE)
  viewedAt: Date | null;

  // Valor do negócio (R$) exibido no card do Kanban
  @Default(0)
  @Column(DataType.DECIMAL(12, 2))
  value: number;

  /** Data da venda/valor atual; o histórico fica em TicketValueHistories. */
  @Column
  valueAt: Date | null;

  /**
   * Tipo do valor: `monthly` (mensalidade) ou `one_time` (pagamento único).
   * Só é perguntado onde a empresa ligou (`Settings.salesValueKind`); nulo é
   * "não informado". Ver `helpers/tipoDoValor`.
   */
  @Column
  valueKind: string | null;

  /**
   * Comissão sobre a venda — a fotografia tirada quando o card fecha com
   * valor (`RegistrarComissaoDaVendaService`). O % e o beneficiário congelam;
   * o valor acompanha a correção do `value`. Nulos = sem comissão
   * configurada, que não é o mesmo que R$ 0.
   */
  @Column(DataType.DECIMAL(5, 2))
  commissionRate: number | null;

  @Column(DataType.DECIMAL(12, 2))
  commissionAmount: number | null;

  @Column
  commissionUserId: number | null;

  /**
   * Por onde o atendimento foi assumido: `phone` (WhatsApp do aparelho — não
   * se sabe QUEM) ou a origem do aceite no CRM. Nulo quando volta para a fila.
   * O card do Kanban mostra "Assumido no WA" quando é `phone` sem dono.
   */
  @Column
  acceptedVia: string | null;

  /** Como a venda foi feita ("ligacao" | "whatsapp" | "presencial" | "outro"); nulo = não informado. */
  @Column
  saleChannel: string | null;

  /**
   * De onde o lead veio, dito à mão ("instagram", "indicacao"…); nulo = a tela
   * infere pelo referral, pela regra da landing ou pela conexão. Ver
   * `helpers/origemDoLeadManual.ts`.
   */
  @Column
  leadSource: string | null;

  /**
   * Em qual funil do Kanban este card está.
   *
   * NULO quer dizer "o funil PADRÃO da empresa", nunca "nenhum" — é o que faz
   * os 39 mil atendimentos anteriores aos pipelines continuarem aparecendo no
   * quadro principal sem terem sido carimbados um a um.
   */
  @ForeignKey(() => Pipeline)
  @Column
  pipelineId: number | null;

  @BelongsTo(() => Pipeline)
  pipeline: Pipeline;

  @Default(false)
  @Column
  isGroup: boolean;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;

  @ForeignKey(() => User)
  @Column
  userId: number;

  @BelongsTo(() => User)
  user: User;

  @ForeignKey(() => Contact)
  @Column
  contactId: number;

  @BelongsTo(() => Contact)
  contact: Contact;

  @ForeignKey(() => Whatsapp)
  @Column
  whatsappId: number;

  @BelongsTo(() => Whatsapp)
  whatsapp: Whatsapp;

  @ForeignKey(() => Queue)
  @Column
  queueId: number;

  @BelongsTo(() => Queue)
  queue: Queue;

  @Column
  chatbot: boolean;

  @ForeignKey(() => QueueOption)
  @Column
  queueOptionId: number;

  @BelongsTo(() => QueueOption)
  queueOption: QueueOption;

  @HasMany(() => Message)
  messages: Message[];

  @HasMany(() => TicketTag)
  ticketTags: TicketTag[];

  @BelongsToMany(() => Tag, () => TicketTag)
  tags: Tag[];

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @Default(uuidv4())
  @Column
  uuid: string;

  @BeforeCreate
  static setUUID(ticket: Ticket) {
    ticket.uuid = uuidv4();
  }

  @Default(false)
  @Column
  useIntegration: boolean;

  @ForeignKey(() => QueueIntegrations)
  @Column
  integrationId: number;

  @BelongsTo(() => QueueIntegrations)
  queueIntegration: QueueIntegrations;

  @Column
  typebotSessionId: string;

  @Default(false)
  @Column
  typebotStatus: boolean

  @ForeignKey(() => Prompt)
  @Column
  promptId: number;

  @BelongsTo(() => Prompt)
  prompt: Prompt;

  @Column
  fromMe: boolean;

  @AllowNull(false)
  @Default(0)
  @Column
  amountUsedBotQueues: number;

  @Column
  flowWebhook: boolean;

  @Column
  lastFlowId: string;

  @Column
  hashFlowId: string;

  @Column
  flowStopped: string;

  @Column(DataType.JSON)
  dataWebhook: {} | null;

  // Atendimento que veio de uma IMPORTAÇÃO de histórico do WhatsApp, não de
  // uma conversa que aconteceu no CRM. Fica de fora dos Relatórios e do
  // Dashboard — ver a migration para o porquê.
  @Default(false)
  @Column
  importedHistory: boolean;

  /*
   * Por que o atendimento foi finalizado.
   *
   * São três colunas porque são três perguntas diferentes:
   *
   * - `closeReasonId` é o vínculo com a lista da empresa. É por ele que o
   *   relatório filtra e agrupa — agrupar pelo texto faria uma correção de
   *   digitação no cadastro rachar a barra do gráfico em duas.
   * - `closeReason` é o nome COPIADO no instante do fechamento, a mesma
   *   fotografia de `TicketOrigins`: renomear ou desativar o motivo amanhã não
   *   reescreve o que já foi fechado.
   * - `closeNote` é a observação de quem fechou. Não entra em contagem
   *   nenhuma — texto livre não agrupa.
   */
  @ForeignKey(() => TicketCloseReason)
  @Column
  closeReasonId: number;

  @BelongsTo(() => TicketCloseReason)
  closeReasonRule: TicketCloseReason;

  @Column
  closeReason: string;

  @Column(DataType.TEXT)
  closeNote: string;
}

export default Ticket;
