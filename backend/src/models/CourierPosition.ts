import {
  Table,
  Column,
  CreatedAt,
  Model,
  PrimaryKey,
  AutoIncrement,
  DataType,
  ForeignKey,
  BelongsTo
} from "sequelize-typescript";
import Company from "./Company";
import Courier from "./Courier";

/** Um ponto da trajetória do motoboy, gravado só durante entrega ativa. */
@Table({ tableName: "CourierPositions", updatedAt: false })
class CourierPosition extends Model<CourierPosition> {
  @PrimaryKey
  @AutoIncrement
  @Column(DataType.BIGINT)
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @ForeignKey(() => Courier)
  @Column
  courierId: number;

  @BelongsTo(() => Courier)
  courier: Courier;

  @Column(DataType.DOUBLE)
  lat: number;

  @Column(DataType.DOUBLE)
  lng: number;

  /** km/h (o app manda em nós; convertido na chegada). */
  @Column(DataType.DOUBLE)
  speed: number | null;

  @Column(DataType.DOUBLE)
  bearing: number | null;

  @Column(DataType.DOUBLE)
  accuracy: number | null;

  @Column(DataType.INTEGER)
  battery: number | null;

  @Column(DataType.DATE)
  recordedAt: Date;

  @CreatedAt
  createdAt: Date;
}

export default CourierPosition;
