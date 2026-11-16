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

/**
 * Motoboy da loja. `trackerToken` é o identificador que vai no app de
 * rastreio (Traccar Client) — nunca sai por API para quem não é admin.
 */
@Table({ tableName: "Couriers" })
class Courier extends Model<Courier> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @Column(DataType.STRING)
  name: string;

  @Column(DataType.STRING)
  phone: string;

  @Default(true)
  @Column(DataType.BOOLEAN)
  active: boolean;

  @Column(DataType.STRING)
  trackerToken: string;

  @Column(DataType.DOUBLE)
  lastLat: number | null;

  @Column(DataType.DOUBLE)
  lastLng: number | null;

  @Column(DataType.DATE)
  lastAt: Date | null;

  /** Último contato do app, com ou sem entrega (sem guardar a posição). */
  @Column(DataType.DATE)
  lastSeenAt: Date | null;

  @Column(DataType.INTEGER)
  lastBattery: number | null;

  @Column(DataType.DOUBLE)
  lastSpeed: number | null;

  @Column(DataType.DOUBLE)
  lastBearing: number | null;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default Courier;
