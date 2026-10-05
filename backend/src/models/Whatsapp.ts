import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  DataType,
  PrimaryKey,
  AutoIncrement,
  Default,
  AllowNull,
  HasMany,
  Unique,
  BelongsToMany,
  ForeignKey,
  BelongsTo,
  BeforeCreate
} from "sequelize-typescript";
import { v4 as uuidv4 } from "uuid";
import Queue from "./Queue";
import Ticket from "./Ticket";
import WhatsappQueue from "./WhatsappQueue";
import Company from "./Company";
import Prompt from "./Prompt";
import QueueIntegrations from "./QueueIntegrations";
import {FlowBuilderModel} from "./FlowBuilder";
import Pipeline from "./Pipeline";

@Table
class Whatsapp extends Model<Whatsapp> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @AllowNull
  @Unique
  @Column(DataType.TEXT)
  name: string;

  @Column(DataType.TEXT)
  session: string;

  @Column(DataType.TEXT)
  qrcode: string;

  @Column
  status: string;

  @Column
  battery: string;

  @Column
  plugged: boolean;

  @Column
  retries: number;

  @Default("")
  @Column(DataType.TEXT)
  greetingMessage: string;

  @Default("")
  @Column(DataType.TEXT)
  farewellMessage: string;

  @Default("")
  @Column(DataType.TEXT)
  complationMessage: string;

  @Default("")
  @Column(DataType.TEXT)
  outOfHoursMessage: string;

  @Default("")
  @Column(DataType.TEXT)
  ratingMessage: string;

  @Column({ defaultValue: "stable" })
  provider: string;

  // Canal da conexão: "baileys" (não-oficial, padrão) ou "official" (Meta Cloud API)
  @Default("baileys")
  @Column
  channel: string;

  // Credenciais da API Oficial (Meta Cloud API) — usadas quando channel === "official"
  @Column
  officialWabaId: string;

  @Column
  officialPhoneNumberId: string;

  @Column(DataType.TEXT)
  officialAccessToken: string;

  @Column
  officialVerifyToken: string;

  @Default("v21.0")
  @Column
  officialApiVersion: string;

  // Dataset da WABA que recebe as conversões (Conversions API para Business
  // Messaging). Criado uma vez por WABA e guardado aqui como cache — não muda.
  @Column
  metaDatasetId: string;

  // Coexistência: o número segue ativo no app WhatsApp Business e também na
  // Cloud API. Quando true, o Embedded Signup pula o /register e passamos a
  // aceitar os webhooks smb_message_echoes (mensagens enviadas pelo celular).
  @Default(false)
  @Column
  officialCoexistence: boolean;

  // Conexão do SaaS de agentes: o CRM só repassa o webhook cru da Meta para a
  // integração e não grava nada (ver `EncaminharPonteService`).
  @Default(false)
  @Column
  somentePonte: boolean;

  // Sincronização do histórico do app (Coexistência). Estados possíveis em
  // `helpers/historySync.ts`. A Meta aceita o pedido uma vez só, e a resposta
  // não revela se o cliente aprovou — quem conta é o webhook que chega.
  @Column
  historySyncStatus: string;

  @Column
  historySyncRequestedAt: Date;

  // Credenciais do canal Hub NotificaMe — usadas quando channel === "hub"
  @Column(DataType.TEXT)
  hubToken: string;

  // Tipo do canal no Hub: "whatsapp" | "facebook" | "instagram"
  @Column
  hubChannel: string;

  // Identificador do remetente no Hub (from no envio / to no recebimento)
  @Column
  hubFrom: string;

  // Instagram Direct nativo (Instagram API com Instagram Login) — usados
  // quando channel === "instagram". Não confundir com hubChannel ===
  // "instagram", que passa pelo intermediário NotificaMe.
  //
  // Id da conta profissional (o `user_id` do /me): é o `{ig-user-id}` da rota
  // de envio e a chave que liga um webhook a esta conexão.
  @Column
  instagramUserId: string;

  // O outro id que a Meta devolve para a MESMA conta (o `id` do /me,
  // app-scoped). Guardado só porque a doc da Meta não é consistente sobre qual
  // dos dois aparece em `entry.id` do webhook — o handler procura pelos dois.
  @Column
  instagramAppScopedId: string;

  // Token da própria conta do Instagram (não de Página). Vale 60 dias e é
  // renovado pelo job InstagramTokenMonitor; sem renovação a conexão morre.
  @Column(DataType.TEXT)
  instagramAccessToken: string;

  // Quando o token acima expira. É por esta data que o job decide o que renovar.
  @Column
  instagramTokenExpiresAt: Date;

  @Column
  instagramUsername: string;

  // Telegram (Bot API) — usados quando channel === "telegram". O token e o
  // segredo do webhook NUNCA saem por API (ver toJSON).
  @Column(DataType.TEXT)
  telegramBotToken: string;

  @Column
  telegramBotId: string;

  @Column
  telegramBotUsername: string;

  @Column
  telegramWebhookSecret: string;

  // Telegram Business: bot ligado a uma conta Premium.
  @Column
  telegramBusinessConnectionId: string;

  @Column
  telegramBusinessUserId: string;

  @Column
  telegramBusinessUsername: string;

  // Messenger nativo (Página do Facebook) — usados quando channel ===
  // "messenger". O token da Página NUNCA sai por API (ver toJSON).
  @Column
  messengerPageId: string;

  @Column
  messengerPageName: string;

  @Column(DataType.TEXT)
  messengerPageToken: string;

  // Token do canal iaSolution Hub — usado quando channel === "iasolution"
  @Column(DataType.TEXT)
  iasolutionToken: string;

  // Credenciais do canal uazapi (uazapiGO) — usadas quando channel === "uazapi".
  // O servidor/admintoken são globais (env); guardamos aqui o token e o id da
  // instância criada para esta conexão.
  @Column(DataType.TEXT)
  uazapiToken: string;

  @Column
  uazapiInstanceId: string;

  // Canal uazapi: quando true, mensagens de grupo aparecem no CRM. Mesmo assim,
  // grupos NUNCA são encaminhados ao agente externo.
  @Default(false)
  @Column
  importGroups: boolean;

  @Default(false)
  @AllowNull
  @Column
  isDefault: boolean;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;

  @HasMany(() => Ticket)
  tickets: Ticket[];

  @BelongsToMany(() => Queue, () => WhatsappQueue)
  queues: Array<Queue & { WhatsappQueue: WhatsappQueue }>;

  @HasMany(() => WhatsappQueue)
  whatsappQueues: WhatsappQueue[];

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  /**
   * Em qual funil nasce o lead que chegar por esta conexão.
   *
   * É o que resolve a Ritech, que tem Varejo e Atacado no mesmo painel e
   * transformou uma delas em COLUNA do quadro por não ter onde pôr. Nulo usa o
   * funil padrão da empresa.
   */
  @ForeignKey(() => Pipeline)
  @Column
  pipelineId: number | null;

  @BelongsTo(() => Pipeline)
  pipeline: Pipeline;

  // Token da conexão para a API externa (Authorization: Bearer). Gerado
  // automaticamente como UUID quando não informado, para não depender de o
  // usuário digitar algo forte (e nunca ficar vazio, o que casaria com
  // qualquer conexão no tokenAuth).
  @Column
  token: string;

  @BeforeCreate
  static setToken(whatsapp: Whatsapp) {
    if (!whatsapp.token || !whatsapp.token.trim()) {
      whatsapp.token = uuidv4();
    }
  }

  //@Default(0)
  //@Column
  //timeSendQueue: number;

  //@Column
  //sendIdQueue: number;

  @Column
  transferQueueId: number;

  @Column
  timeToTransfer: number;

  @ForeignKey(() => Prompt)
  @Column
  promptId: number;

  @BelongsTo(() => Prompt)
  prompt: Prompt;

  @ForeignKey(() => QueueIntegrations)
  @Column
  integrationId: number;

  @BelongsTo(() => QueueIntegrations)
  queueIntegrations: QueueIntegrations;

  @Column
  maxUseBotQueues: number;

  @Column
  timeUseBotQueues: string;

  @Column
  expiresTicket: number;

  @Column
  expiresInactiveMessage: string;

  @ForeignKey(() => FlowBuilderModel)
  @Column
  flowIdNotPhrase: number;

  @ForeignKey(() => FlowBuilderModel)
  @Column
  flowIdWelcome: number;

  @BelongsTo(() => FlowBuilderModel)
  flowBuilder: FlowBuilderModel

  toJSON(): any {
    const valores: any = super.toJSON();
    // O token dá controle total do bot, e o segredo autentica o webhook. A tela
    // só precisa saber SE existe token.
    valores.telegramHasToken = !!valores.telegramBotToken;
    delete valores.telegramBotToken;
    delete valores.telegramWebhookSecret;
    valores.messengerHasToken = !!valores.messengerPageToken;
    delete valores.messengerPageToken;
    return valores;
  }
}

export default Whatsapp;
