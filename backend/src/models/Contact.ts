import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  AutoIncrement,
  AllowNull,
  Unique,
  Default,
  HasMany,
  ForeignKey,
  BelongsTo,
  DataType
} from "sequelize-typescript";
import ContactCustomField from "./ContactCustomField";
import Ticket from "./Ticket";
import Company from "./Company";
import Schedule from "./Schedule";
import Whatsapp from "./Whatsapp";

@Table
class Contact extends Model<Contact> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @Column
  name: string;

  @AllowNull(false)
  @Unique
  @Column
  number: string;

  @AllowNull(false)
  @Default("")
  @Column
  email: string;

  /** CPF/CNPJ e endereço, guardados a partir da O.S. para a NFS-e (2026-11-05). */
  @Column(DataType.STRING)
  document: string;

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

  /**
   * TEXT, não STRING: a URL da foto do CDN da Meta é assinada e passa de 500
   * caracteres (medido: 527 no Instagram). Ver a migration
   * 20260807140000-widen-contact-profile-pic-url.
   */
  @Default("")
  @Column(DataType.TEXT)
  profilePicUrl: string;

  /** o id do cliente no GestãoClick da loja, quando já cadastrado/encontrado */
  @Column
  gestaoClickClienteId: string;

  /**
   * Data de nascimento. `DATEONLY` de propósito — ver a migration
   * 20260831140000: com hora, o container em UTC e a loja em UTC-3 fariam a
   * felicitação sair um dia cedo, todo ano.
   *
   * O que a felicitação usa é dia e mês; o ano vai junto porque a coluna é uma
   * data, e nada depende dele.
   */
  @Column(DataType.DATEONLY)
  birthDate: string;

  /** Quando saiu a última felicitação. É o que impede a mensagem repetida. */
  @Column(DataType.DATE)
  lastBirthdayGreetingAt: Date;

  @Default(false)
  @Column
  isGroup: boolean;

  @Default(false)
  @Column
  disableBot: boolean;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;

  @HasMany(() => Ticket)
  tickets: Ticket[];

  @HasMany(() => ContactCustomField)
  extraInfo: ContactCustomField[];

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @HasMany(() => Schedule, {
    onUpdate: "CASCADE",
    onDelete: "CASCADE",
    hooks: true
  })
  schedules: Schedule[];

  // Telegram: por qual conexão Business a última mensagem chegou (nulo = direto
  // ao bot). O envio responde pelo mesmo caminho.
  @Column
  telegramBusinessConnectionId: string;

  @ForeignKey(() => Whatsapp)
  @Column
  whatsappId: number;

  @BelongsTo(() => Whatsapp)
  whatsapp: Whatsapp;
}

export default Contact;
