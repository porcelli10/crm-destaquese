import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  AutoIncrement,
  DataType,
  BelongsTo,
  ForeignKey
} from "sequelize-typescript";
import Company from "./Company";

@Table
class Announcement extends Model<Announcement> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @Column
  priority: number; //1 - alta, 2 - média, 3 - baixa

  @Column
  title: string;

  @Column(DataType.TEXT)
  text: string;

  @Column
  mediaPath: string;

  @Column
  mediaName: string;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  // Espelha approvalStatus === "aprovado" (o sininho antigo lê isto).
  @Column
  status: boolean;

  // pendente | aprovado | recusado | arquivado — ver helpers/comunicado.ts
  @Column
  approvalStatus: string;

  @Column
  ctaLabel: string;

  @Column(DataType.TEXT)
  ctaUrl: string;

  // JSON com ids de empresa; nulo = todas.
  @Column(DataType.TEXT)
  companyIds: string;

  @Column
  onlyAdmins: boolean;

  @Column
  publishedAt: Date;

  @Column
  approvedById: number;

  @Column
  approvedByName: string;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;

  @BelongsTo(() => Company)
  company: Company;
}

export default Announcement;
