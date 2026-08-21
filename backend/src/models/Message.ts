import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  DataType,
  PrimaryKey,
  Default,
  BelongsTo,
  ForeignKey
} from "sequelize-typescript";
import Contact from "./Contact";
import Ticket from "./Ticket";
import Company from "./Company";
import Queue from "./Queue";
import User from "./User";

@Table
class Message extends Model<Message> {
  @PrimaryKey
  @Column
  id: string;

  @Column(DataType.STRING)
  remoteJid: string;

  @Column(DataType.STRING)
  participant: string;

  @Column(DataType.STRING)
  dataJson: string;

  @Default(0)
  @Column
  ack: number;

  @Default(false)
  @Column
  read: boolean;

  @Default(false)
  @Column
  fromMe: boolean;

  @Column(DataType.TEXT)
  body: string;

  @Column(DataType.STRING)
  get mediaUrl(): string | null {
    if (this.getDataValue("mediaUrl")) {
      return `${process.env.BACKEND_URL}/public/${this.getDataValue(
        "mediaUrl"
      )}`;
    }
    return null;
  }

  @Column
  mediaType: string;

  @Default(false)
  @Column
  isDeleted: boolean;

  @CreatedAt
  @Column(DataType.DATE(6))
  createdAt: Date;

  @UpdatedAt
  @Column(DataType.DATE(6))
  updatedAt: Date;

  @ForeignKey(() => Message)
  @Column
  quotedMsgId: string;

  @BelongsTo(() => Message, "quotedMsgId")
  quotedMsg: Message;

  @ForeignKey(() => Ticket)
  @Column
  ticketId: number;

  @BelongsTo(() => Ticket)
  ticket: Ticket;

  @ForeignKey(() => Contact)
  @Column
  contactId: number;

  @BelongsTo(() => Contact, "contactId")
  contact: Contact;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @ForeignKey(() => Queue)
  @Column
  queueId: number;

  @BelongsTo(() => Queue)
  queue: Queue;
  
  @Default(false)
  @Column
  isEdited: boolean;

  /**
   * Quem escreveu: `user` (pessoa pelo CRM), `phone` (pessoa pelo celular),
   * `ai` (o agente), `system` (campanha, O.S., agendamento).
   *
   * **Nulo em mensagem anterior a 2026-08-07** — origem desconhecida, e assim
   * deve ficar: classificar depois do fato seria inventar histórico. Ver a
   * migration `20260807210000-add-origin-to-messages`.
   */
  @Column(DataType.STRING)
  origin: string | null;

  /**
   * Por que a mensagem não foi entregue, em português, quando `ack === 0`.
   *
   * Vem dos `statuses[].errors[]` do webhook, traduzido por
   * `helpers/motivoDaFalhaNoEnvio`. O `ack 0` diz que falhou; só isto diz o
   * que fazer a respeito — janela de 24h fechada, número sem WhatsApp e
   * template pausado pedem reações diferentes.
   *
   * Nulo em mensagem que não falhou e em toda falha anterior a 2026-08-17.
   */
  @Column(DataType.TEXT)
  failureReason: string | null;

  /**
   * O que foi dito no áudio, transcrito NA PRÓPRIA VPS pelo serviço
   * `crm-destaquese_transcricao` (faster-whisper, modelo `medium`).
   *
   * É cache: transcrever custa CPU da mesma máquina que roda o CRM, e o texto
   * não muda. Preenchido só quando alguém aperta "Transcrever" — não há
   * transcrição automática, por decisão de 2026-08-21.
   *
   * **Não é registro literal.** Medido com áudios reais dos clientes, o modelo
   * erra nome próprio com alguma frequência (fala rápida, sotaque regional e o
   * áudio já comprimido pelo WhatsApp). A tela marca isso como transcrição
   * automática; nenhuma regra do sistema lê este campo para decidir nada.
   */
  @Column(DataType.TEXT)
  transcription: string | null;

  /**
   * `pronta` | `vazia` | `falhou` | `sem_arquivo`. Nulo = ninguém pediu.
   *
   * Existe porque `transcription` nula não distingue "ninguém pediu" de
   * "pedimos e não havia fala": sem ele, a tela ofereceria o botão de novo num
   * áudio que já se sabe ser silêncio.
   */
  @Column
  transcriptionStatus: string | null;

  /**
   * A mensagem veio de uma IMPORTAÇÃO de histórico, não de uma conversa que
   * aconteceu aqui.
   *
   * `Tickets.importedHistory` marca o atendimento que a importação criou; esta
   * marca o caso em que a conversa antiga é anexada a um atendimento REAL, que
   * aquela não alcança. Sem ela, `ReportService/messageTimes` passa a medir o
   * tempo de resposta pela mensagem mais antiga do ticket — uma conversa de
   * meses atrás carimbada no dia em que o atendimento nasceu.
   */
  @Default(false)
  @Column
  importedHistory: boolean;

  /** Preenchido só quando `origin === "user"`: qual atendente escreveu. */
  @ForeignKey(() => User)
  @Column
  userId: number | null;

  @BelongsTo(() => User)
  user: User;
}

export default Message;
