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
  HasMany,
  Default
} from "sequelize-typescript";
import Company from "./Company";
import Contact from "./Contact";
import Ticket from "./Ticket";
import User from "./User";
import ServiceOrderItem from "./ServiceOrderItem";
import ServiceOrderSituation from "./ServiceOrderSituation";

@Table({ tableName: "ServiceOrders" })
class ServiceOrder extends Model<ServiceOrder> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  // Sequencial por empresa (não é o id). Índice único (companyId, number).
  @Column
  number: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @ForeignKey(() => Contact)
  @Column
  contactId: number;

  @BelongsTo(() => Contact)
  contact: Contact;

  @ForeignKey(() => Ticket)
  @Column
  ticketId: number;

  @BelongsTo(() => Ticket)
  ticket: Ticket;

  @ForeignKey(() => User)
  @Column
  userId: number;

  @BelongsTo(() => User)
  user: User;

  @Default("aberto")
  @Column(DataType.STRING)
  status: string;

  // Snapshot do cliente no momento da abertura.
  @Column(DataType.STRING)
  customerName: string;

  @Column(DataType.STRING)
  customerPhone: string;

  @Column(DataType.STRING)
  customerDocument: string;

  @Column(DataType.TEXT)
  address: string;

  /** Tomador da NFS-e em campos próprios (2026-11-05). `address` vira o texto montado deles. */
  @Column(DataType.STRING)
  customerEmail: string;

  /** Nascimento do cliente (2026-11-06). DATEONLY: é um dia civil, como `Contacts.birthDate`. */
  @Column(DataType.DATEONLY)
  customerBirthDate: string;

  @Column(DataType.STRING)
  addressZip: string;

  @Column(DataType.STRING)
  addressStreet: string;

  @Column(DataType.STRING)
  addressNumber: string;

  @Column(DataType.STRING)
  addressComplement: string;

  @Column(DataType.STRING)
  addressDistrict: string;

  @Column(DataType.STRING)
  addressCity: string;

  @Column(DataType.STRING)
  addressState: string;

  @Column(DataType.STRING)
  addressCityCode: string;

  @Column(DataType.STRING)
  equipmentType: string;

  @Column(DataType.STRING)
  brand: string;

  @Column(DataType.STRING)
  model: string;

  @Column(DataType.STRING)
  serialNumber: string;

  /** Cor do aparelho (2026-11-03). */
  @Column(DataType.STRING)
  color: string;

  @Column(DataType.TEXT)
  accessories: string;

  @Column(DataType.TEXT)
  condition: string;

  @Column(DataType.STRING)
  devicePassword: string;

  @Column(DataType.TEXT)
  reportedIssue: string;

  @Column(DataType.TEXT)
  diagnosis: string;

  @Column(DataType.TEXT)
  solution: string;

  @Column(DataType.TEXT)
  internalNotes: string;

  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  discount: number;

  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  totalValue: number;

  @Column(DataType.STRING)
  paymentMethod: string;

  // Parcelas do crédito. Nulo = à vista / sem parcelamento.
  @Column(DataType.INTEGER)
  installments: number;

  @Default(0)
  @Column
  warrantyDays: number;

  @Column(DataType.DATE)
  openedAt: Date;

  /**
   * Token do link publico de acompanhamento (32 hex). Nao e o id: /os/57
   * seria adivinhavel e abriria a O.S. de outro cliente.
   */
  @Column(DataType.STRING)
  publicToken: string;

  @Column(DataType.DATE)
  deliveryForecast: Date;

  @Column(DataType.DATE)
  approvedAt: Date;

  @Column(DataType.DATE)
  closedAt: Date;

  // JSON: [{ status, at, userId, userName }]
  @Column(DataType.TEXT)
  statusHistory: string;

  /** Estado do aparelho na entrada, item a item (JSON). Vai no PDF. */
  @Column(DataType.TEXT)
  checklist: string;

  /** Observações sobre o estado do aparelho na entrada. */
  @Column(DataType.TEXT)
  entryNotes: string;

  /** JSON: nomes dos arquivos (em public/) das fotos do aparelho na entrada. */
  @Column(DataType.TEXT)
  entryPhotos: string;

  /** Quem esta com o aparelho na bancada — diferente de quem abriu a O.S. */
  @ForeignKey(() => User)
  @Column
  technicianId: number;

  @BelongsTo(() => User, "technicianId")
  technician: User;

  // Situação criada pela empresa (2026-12-03). Equivale ao `status`, que
  // continua mandando em todas as regras; nulo = só a etapa fixa.
  @ForeignKey(() => ServiceOrderSituation)
  @Column
  situationId: number;

  @BelongsTo(() => ServiceOrderSituation, "situationId")
  situation: ServiceOrderSituation;

  /*
   * Comissão do técnico (2026-11-25): FOTOGRAFIA gravada quando a O.S. é
   * concluída (`ComissaoDoTecnicoService`). Paga = não muda mais.
   */
  @ForeignKey(() => User)
  @Column
  commissionUserId: number | null;

  @BelongsTo(() => User, "commissionUserId")
  commissionUser: User;

  @Column(DataType.DECIMAL(5, 2))
  commissionRate: number | null;

  /** "servico" (mão de obra) | "total" */
  @Column(DataType.STRING)
  commissionBase: string | null;

  @Column(DataType.DECIMAL(12, 2))
  commissionBaseValue: number | null;

  @Column(DataType.DECIMAL(12, 2))
  commissionAmount: number | null;

  @Column(DataType.DATE)
  commissionAt: Date | null;

  @Column(DataType.DATE)
  commissionPaidAt: Date | null;

  @Column
  commissionClosingId: number | null;

  /** "assistencia" | "pelicula" (tipoDaOs.ts). */
  @Default("assistencia")
  @Column(DataType.STRING)
  kind: string;

  /** Na O.S. de assistência: a película foi aplicada? */
  @Default(false)
  @Column(DataType.BOOLEAN)
  filmApplied: boolean;

  /** Tipo da película (vidro, 3D, privacidade, hidrogel...). Texto livre. */
  @Column(DataType.STRING)
  filmType: string;

  /** Precisa pedir peça para concluir o conserto (sinal visual + filtro). */
  @Default(false)
  @Column(DataType.BOOLEAN)
  needsPart: boolean;

  /** Marcado pela equipe: destaca no quadro, na lista e no Modo TV. */
  @Default(false)
  @Column(DataType.BOOLEAN)
  urgent: boolean;

  /** Qual peça precisa ser pedida (texto livre). */
  @Column(DataType.STRING)
  partDescription: string;

  /** Carimbo do envio do follow-up pós-venda (7 dias após finalizar). Nulo = não saiu. */
  @Column(DataType.DATE)
  followupEnviadoAt: Date;

  /*
   * Régua de lembretes (2026-11-30, `lembretesDaOs`). `retiradoEm`: o cliente
   * levou o aparelho — para os lembretes de retirada. `abandonadoEm`: passou do
   * prazo pronto sem retirada. `lembretesEnviados`: quantas casas da régua do
   * status atual já saíram (zera quando o status muda).
   */
  @Column(DataType.DATE)
  retiradoEm: Date | null;

  @Column(DataType.DATE)
  abandonadoEm: Date | null;

  @Default(0)
  @Column(DataType.INTEGER)
  lembretesEnviados: number;

  @Column(DataType.DATE)
  ultimoLembreteEm: Date | null;

  /** Alertas da equipe: prazo que já teve alerta de véspera; orçamento atrasado avisado. */
  @Column(DataType.STRING(10))
  alertaPrazoPara: string | null;

  @Column(DataType.DATE)
  alertaOrcamentoEm: Date | null;

  /** Dupla conferência na entrega: quem conferiu (2ª pessoa) e quando. */
  @ForeignKey(() => User)
  @Column
  conferidoPorId: number | null;

  @BelongsTo(() => User, "conferidoPorId")
  conferidoPor: User;

  @Column(DataType.DATE)
  conferidoEm: Date | null;

  /** JSON do checklist de acessórios marcado na entrega. */
  @Column(DataType.TEXT)
  entregaAcessorios: string | null;

  /** JSON [{ arquivo, status, em }]: fotos do reparo, mandadas com o aviso do status. */
  @Column(DataType.TEXT)
  fotosManutencao: string | null;

  /** Aviso de "pronto" guardado até o último equipamento do cliente ficar pronto. */
  @Default(false)
  @Column(DataType.BOOLEAN)
  avisoProntoAdiado: boolean;

  /** Compromisso da previsão de entrega na agenda Google. */
  @Column(DataType.STRING)
  agendaEventoId: string | null;

  @HasMany(() => ServiceOrderItem)
  items: ServiceOrderItem[];

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default ServiceOrder;
