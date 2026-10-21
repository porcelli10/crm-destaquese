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
  DataType
} from "sequelize-typescript";

import Ticket from "./Ticket";
import Company from "./Company";
import LeadOriginRule from "./LeadOriginRule";

/**
 * De onde este atendimento veio, quando a origem não vem da plataforma.
 *
 * O referral da Meta continua em `TicketReferrals` e tem precedência: ele vem
 * do webhook da própria Meta, enquanto isto aqui vem de um texto que o cliente
 * podia ter apagado antes de enviar.
 *
 * `plataforma`, `campanha` e `marcador` são CÓPIAS do que a regra dizia no
 * momento da atribuição, não um join. A origem de um atendimento é um fato do
 * dia em que ele nasceu — renomear a campanha depois não pode reescrever o
 * passado, e apagar a regra não pode apagar a origem.
 */
@Table({ tableName: "TicketOrigins" })
class TicketOrigin extends Model<TicketOrigin> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Ticket)
  @Column
  ticketId: number;

  @BelongsTo(() => Ticket)
  ticket: Ticket;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @ForeignKey(() => LeadOriginRule)
  @Column
  ruleId: number;

  @BelongsTo(() => LeadOriginRule)
  rule: LeadOriginRule;

  @Column
  plataforma: string;

  @Column
  campanha: string;

  @Column(DataType.TEXT)
  marcador: string;

  // O `gclid` do Google. Nulo até a landing page registrar o clique.
  @Column(DataType.TEXT)
  clickId: string;

  // O grupo de anúncios (`utm_content`) e a palavra-chave (`utm_term`) do
  // clique. Só existem quando a origem veio do clique registrado: a frase do
  // WhatsApp não carrega nenhum dos dois — é justamente por isso que a agência
  // da Maxtec/Protec pediu que a campanha não fosse lida da mensagem.
  @Column(DataType.TEXT)
  grupo: string;

  @Column(DataType.TEXT)
  palavraChave: string;

  // A página do site de onde veio o clique ("ibtechmanaus.com/iphones"), pelo
  // `paginaDoClique`. Nula quando a origem veio da frase do wa.me.
  @Column(DataType.TEXT)
  pagina: string;

  // Quando a venda foi devolvida ao Google. É a trava contra conversão
  // duplicada: gravado ANTES do envio e revertido na falha — a mesma regra do
  // `TicketReferrals.conversionSentAt` da Meta.
  @Column
  conversionSentAt: Date;

  @Column
  conversionValue: number;

  // O último motivo de recusa, para a tela responder sem abrir log.
  @Column(DataType.TEXT)
  conversionError: string;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default TicketOrigin;
