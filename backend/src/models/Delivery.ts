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
import Courier from "./Courier";
import Ticket from "./Ticket";
import Contact from "./Contact";
import ServiceOrder from "./ServiceOrder";
import User from "./User";

/** Entrega (loja → cliente) ou busca (cliente → loja) com motoboy. */
@Table({ tableName: "Deliveries" })
class Delivery extends Model<Delivery> {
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
  number: number;

  // "entrega" | "busca"
  @Default("entrega")
  @Column(DataType.STRING)
  kind: string;

  // aguardando | a_caminho | chegando | concluida | cancelada
  @Default("aguardando")
  @Column(DataType.STRING)
  status: string;

  @ForeignKey(() => Courier)
  @Column
  courierId: number | null;

  @BelongsTo(() => Courier)
  courier: Courier;

  @ForeignKey(() => Ticket)
  @Column
  ticketId: number | null;

  @BelongsTo(() => Ticket)
  ticket: Ticket;

  @ForeignKey(() => Contact)
  @Column
  contactId: number | null;

  @BelongsTo(() => Contact)
  contact: Contact;

  @ForeignKey(() => ServiceOrder)
  @Column
  serviceOrderId: number | null;

  @BelongsTo(() => ServiceOrder)
  serviceOrder: ServiceOrder;

  @Column(DataType.STRING)
  customerName: string;

  @Column(DataType.STRING)
  customerPhone: string;

  @Column(DataType.TEXT)
  address: string;

  @Column(DataType.DOUBLE)
  destLat: number | null;

  @Column(DataType.DOUBLE)
  destLng: number | null;

  @Column(DataType.TEXT)
  notes: string;

  @Column(DataType.STRING)
  publicToken: string;

  @Column(DataType.DATE)
  startedAt: Date | null;

  @Column(DataType.DATE)
  arrivingAt: Date | null;

  @Column(DataType.DATE)
  finishedAt: Date | null;

  @ForeignKey(() => User)
  @Column
  userId: number | null;

  @BelongsTo(() => User)
  user: User;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default Delivery;
