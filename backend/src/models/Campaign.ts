import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  AutoIncrement,
  ForeignKey,
  BelongsTo,
  HasMany,
  Default
} from "sequelize-typescript";
import CampaignShipping from "./CampaignShipping";
import CampaignChannel from "./CampaignChannel";
import Company from "./Company";
import ContactList from "./ContactList";
import Whatsapp from "./Whatsapp";
import Files from "./Files";
import Tag from "./Tag";

@Table({ tableName: "Campaigns" })
class Campaign extends Model<Campaign> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @Column
  name: string;

  @Column({ defaultValue: "" })
  message1: string;

  @Column({ defaultValue: "" })
  message2: string;

  @Column({ defaultValue: "" })
  message3: string;

  @Column({ defaultValue: "" })
  message4: string;

  @Column({ defaultValue: "" })
  message5: string;

  @Column({ defaultValue: "INATIVA" })
  status: string; // INATIVA, PROGRAMADA, EM_ANDAMENTO, CANCELADA, FINALIZADA

  /**
   * Por qual meio a campanha dispara: "whatsapp" (Baileys, o de sempre) ou
   * "sms". Default no banco, para que toda campanha já existente continue
   * fazendo exatamente o que fazia.
   *
   * SMS não tem mídia: `mediaPath` e `fileListId` são ignorados nesse canal.
   */
  @Column({ defaultValue: "whatsapp" })
  channel: string;

  @Column
  mediaPath: string;

  @Column
  mediaName: string;

  @Column
  scheduledAt: Date;

  @Column
  completedAt: Date;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;

  @ForeignKey(() => Tag)
  @Column
  tagId: number;

  @BelongsTo(() => Tag)
  tag: Tag;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @ForeignKey(() => ContactList)
  @Column
  contactListId: number;

  @BelongsTo(() => ContactList)
  contactList: ContactList;

  @ForeignKey(() => Whatsapp)
  @Column
  whatsappId: number;

  @BelongsTo(() => Whatsapp)
  whatsapp: Whatsapp;

  /**
   * De onde sai o público: `list` (a lista importada) ou `contacts` (a base
   * real, por filtro).
   *
   * Medido em 2026-09-04: as listas tinham 1 contato em toda a base contra
   * 139.643 em `Contacts`. O padrão continua `list` porque mudar o padrão
   * mudaria o significado de campanhas já montadas — não há nenhuma, e a
   * escolha barata é a que não muda nada.
   */
  @Default("list")
  @Column
  audienceSource: string;

  /**
   * O filtro do público, em JSON. As regras estão em
   * `helpers/publicoDaCampanha`.
   *
   * Ele é resolvido no INÍCIO do disparo, nunca ao salvar: uma lista tirada
   * na criação é uma fotografia que envelhece — quem virou cliente depois
   * não entraria, e quem pediu para não ser incomodado continuaria dentro.
   */
  @Column
  audienceFilters: string;

  @ForeignKey(() => Files)
  @Column
  fileListId: number;

  @BelongsTo(() => Files)
  fileList: Files;

  @HasMany(() => CampaignShipping)
  shipping: CampaignShipping[];

  /** os canais desta campanha, com o texto e a hora de cada um */
  @HasMany(() => CampaignChannel)
  channels: CampaignChannel[];
}

export default Campaign;
