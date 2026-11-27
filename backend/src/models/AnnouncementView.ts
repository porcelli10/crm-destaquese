import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  AutoIncrement,
  ForeignKey,
  BelongsTo
} from "sequelize-typescript";
import Announcement from "./Announcement";
import User from "./User";
import Company from "./Company";

// Quem já viu cada comunicado do sistema (uma linha por usuário).
@Table
class AnnouncementView extends Model<AnnouncementView> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Announcement)
  @Column
  announcementId: number;

  @BelongsTo(() => Announcement)
  announcement: Announcement;

  @ForeignKey(() => User)
  @Column
  userId: number;

  @BelongsTo(() => User)
  user: User;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @Column
  clickedCta: boolean;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default AnnouncementView;
