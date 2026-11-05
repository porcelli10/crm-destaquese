import {
  Table, Column, CreatedAt, UpdatedAt, Model, PrimaryKey, AutoIncrement,
  DataType, ForeignKey, BelongsTo
} from "sequelize-typescript";
import Company from "./Company";
import ServiceOrder from "./ServiceOrder";
import User from "./User";

/** Uma NFS-e (tentativa de emissão). Ver a migration. */
@Table({ tableName: "ServiceInvoices" })
class ServiceInvoice extends Model<ServiceInvoice> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @ForeignKey(() => ServiceOrder)
  @Column
  serviceOrderId: number;

  @BelongsTo(() => ServiceOrder)
  serviceOrder: ServiceOrder;

  @ForeignKey(() => User)
  @Column
  userId: number;

  @BelongsTo(() => User)
  user: User;

  @Column(DataType.STRING)
  ambiente: string;

  @Column(DataType.STRING)
  serie: string;

  @Column(DataType.BIGINT)
  numeroDps: number;

  @Column(DataType.STRING)
  idDps: string;

  @Column(DataType.STRING)
  status: string;

  @Column(DataType.STRING)
  chaveAcesso: string;

  @Column(DataType.STRING)
  numeroNfse: string;

  @Column(DataType.DECIMAL(12, 2))
  valorServico: number;

  @Column(DataType.STRING)
  tomadorNome: string;

  @Column(DataType.STRING)
  tomadorDocumento: string;

  @Column(DataType.TEXT)
  motivo: string;

  @Column(DataType.TEXT)
  dpsXml: string;

  @Column(DataType.TEXT)
  nfseXml: string;

  @Column(DataType.DATE)
  autorizadaEm: Date;

  @Column(DataType.DATE)
  canceladaEm: Date;

  @Column(DataType.TEXT)
  motivoCancelamento: string;

  @Column(DataType.TEXT)
  eventoCancelamentoXml: string;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default ServiceInvoice;
