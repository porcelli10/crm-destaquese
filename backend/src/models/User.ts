import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  DataType,
  BeforeCreate,
  BeforeUpdate,
  PrimaryKey,
  AutoIncrement,
  Default,
  HasMany,
  BelongsToMany,
  ForeignKey,
  BelongsTo
} from "sequelize-typescript";
import { hash, compare } from "bcryptjs";
import Ticket from "./Ticket";
import Queue from "./Queue";
import UserQueue from "./UserQueue";
import Company from "./Company";
import QuickMessage from "./QuickMessage";
import Whatsapp from "./Whatsapp";

@Table
class User extends Model<User> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @Column
  name: string;

  @Column
  email: string;
  
  @Column
  allTicket: string;

  /**
   * Usuário de perfil `user` que vê os atendimentos da empresa inteira, como o
   * admin. Ver `helpers/podeVerTodasAsConversas`.
   */
  @Default(false)
  @Column(DataType.BOOLEAN)
  verTodasConversas: boolean;

  /**
   * Troca obrigatória da senha no próximo login (2026-12-04): marcada no admin
   * criado junto com a empresa (senha padrão); sai quando ele troca.
   */
  @Default(false)
  @Column(DataType.BOOLEAN)
  mustChangePassword: boolean;

  /** % de comissão do TÉCNICO sobre a O.S. concluída; nulo = usa o da empresa */
  @Column(DataType.DECIMAL(5, 2))
  technicianCommissionRate: number | null;

  /** Base da comissão do técnico: "servico" (mão de obra) | "total"; nulo = empresa */
  @Column(DataType.STRING)
  technicianCommissionBase: string | null;

  /** % de comissão sobre as vendas deste atendente; nulo = usa o da empresa */
  @Column(DataType.DECIMAL(5, 2))
  commissionRate: number | null;

  /**
   * A saudação que sai quando ESTE atendente aceita um atendimento; nulo ou
   * vazio = usa o texto padrão da empresa. Ver `helpers/saudacaoAoAceitar`.
   */
  @Column(DataType.TEXT)
  acceptGreeting: string | null;

  /**
   * O ramal ou o celular deste atendente, para ligar pelo CRM: o provedor
   * toca ele primeiro, e o cliente só é chamado quando ele atende. Ramal fica
   * como veio (2 a 6 dígitos); celular, só dígitos com 55.
   */
  @Column(DataType.STRING)
  voipPhone: string | null;

  @Column(DataType.VIRTUAL)
  password: string;

  @Column
  passwordHash: string;

  @Default(0)
  @Column
  tokenVersion: number;

  @Default("admin")
  @Column
  profile: string;

  @Column
  super: boolean;

  @Column
  online: boolean;

  /**
   * Foto do atendente. Guarda **só o nome do arquivo** em `public/`; quem monta
   * a URL é este getter, exatamente como `Messages.mediaUrl`. Gravar a URL
   * pronta amarraria a linha ao host, e a foto de todo mundo quebraria junto no
   * dia em que o domínio do backend mudasse.
   *
   * Nulo é o estado normal (ninguém é obrigado a ter foto): a tela desenha as
   * iniciais nesse caso, pelo `components/UserAvatar`.
   */
  @Column(DataType.TEXT)
  get profilePicUrl(): string | null {
    const arquivo = this.getDataValue("profilePicUrl");
    if (arquivo) {
      return `${process.env.BACKEND_URL}/public/${arquivo}`;
    }
    return null;
  }

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @HasMany(() => Ticket)
  tickets: Ticket[];

  @BelongsToMany(() => Queue, () => UserQueue)
  queues: Queue[];

  @HasMany(() => QuickMessage, {
    onUpdate: "CASCADE",
    onDelete: "CASCADE",
    hooks: true
  })
  quickMessages: QuickMessage[];

  @ForeignKey(() => Whatsapp)
  @Column
  whatsappId: number;

  @BelongsTo(() => Whatsapp)
  whatsapp: Whatsapp;

  @BeforeUpdate
  @BeforeCreate
  static hashPassword = async (instance: User): Promise<void> => {
    if (instance.password) {
      instance.passwordHash = await hash(instance.password, 8);
    }
  };

  public checkPassword = async (password: string): Promise<boolean> => {
    return compare(password, this.getDataValue("passwordHash"));
  };
}

export default User;
