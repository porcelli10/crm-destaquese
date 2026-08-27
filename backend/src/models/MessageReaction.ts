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
  Default
} from "sequelize-typescript";
import Company from "./Company";
import Message from "./Message";

/**
 * Uma reação, colada na mensagem — não uma mensagem nova.
 *
 * **Uma por lado, por mensagem**, garantido pelo índice único
 * `(messageId, fromMe)`: é a regra do próprio WhatsApp numa conversa de duas
 * pessoas, e é ela que faz reagir de novo TROCAR o emoji em vez de empilhar.
 */
@Table({ tableName: "MessageReactions" })
class MessageReaction extends Model<MessageReaction> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Message)
  @Column
  messageId: string;

  @BelongsTo(() => Message, "messageId")
  message: Message;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  /**
   * Como veio do WhatsApp. Não é normalizado nem validado — quem decide o que
   * é emoji válido é o WhatsApp, e uma segunda régua aqui recusaria reação
   * legítima (bandeira e tom de pele são vários pontos de código juntos).
   */
  @Column
  emoji: string;

  /** A loja (eco do celular) ou o cliente. As duas direções acontecem. */
  @Default(false)
  @Column
  fromMe: boolean;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default MessageReaction;
