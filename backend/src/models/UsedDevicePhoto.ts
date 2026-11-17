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
  BelongsTo
} from "sequelize-typescript";
import Company from "./Company";
import User from "./User";
import UsedDevice from "./UsedDevice";

/**
 * Foto do aparelho usado na compra ou na venda. Ver a migration
 * `20261117120000`. `fileName` é só o nome do arquivo na raiz de `public/`.
 */
@Table({ tableName: "UsedDevicePhotos" })
class UsedDevicePhoto extends Model<UsedDevicePhoto> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @ForeignKey(() => UsedDevice)
  @Column
  usedDeviceId: number;

  @BelongsTo(() => UsedDevice)
  usedDevice: UsedDevice;

  // "compra" | "venda"
  @Column(DataType.STRING)
  stage: string;

  @Column(DataType.STRING)
  fileName: string;

  @ForeignKey(() => User)
  @Column
  userId: number | null;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default UsedDevicePhoto;
