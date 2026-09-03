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
  Default,
  AllowNull,
  Unique
} from "sequelize-typescript";
import Company from "./Company";
import Tag from "./Tag";
import Pipeline from "./Pipeline";
import Whatsapp from "./Whatsapp";
import RoulettePrize from "./RoulettePrize";

/**
 * Uma roleta premiada — que é uma CAMPANHA, não uma configuração da empresa.
 *
 * A mesma loja costuma ter mais de uma ao mesmo tempo (o balcão, a sacola do
 * delivery, o Instagram), cada uma com prêmio, coluna de funil e número de
 * WhatsApp próprios. Em `Settings` haveria uma só por empresa, e desligar a do
 * balcão desligaria as três.
 *
 * O `token` é o que vai impresso dentro do QR code.
 */
@Table
class Roulette extends Model<Roulette> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  /** Nome interno, o da lista no painel. O que o cliente lê é o `title`. */
  @Column
  name: string;

  /**
   * O que vai no QR code: 32 hexadecimais, 128 bits, não enumerável.
   *
   * Identifica a CAMPANHA e não a empresa — de propósito. Revogar a roleta da
   * sacola não derruba a do balcão, e um cartaz antigo que continua circulando
   * não alimenta a campanha nova.
   */
  @Unique
  @Column
  token: string;

  @Default(true)
  @Column
  active: boolean;

  /**
   * A coluna do Kanban em que o lead nasce. Nula = a raia padrão do quadro.
   */
  @ForeignKey(() => Tag)
  @AllowNull(true)
  @Column
  tagId: number | null;

  @BelongsTo(() => Tag, "tagId")
  tag: Tag;

  /**
   * Para qual FUNIL o lead vai.
   *
   * A `tagId` acima escolhe a COLUNA, e a coluna já carrega o funil dela — mas
   * isso não cobre o funil VAZIO, que é o caso real: a Empresa 1 criou um
   * funil "Roleta" sem nenhuma coluna, exatamente para receber estes leads.
   * Sem coluna para escolher, não havia como apontar para ele.
   *
   * Havendo coluna, quem manda é a coluna — `SetTicketKanbanColumnService` é a
   * implementação única de trocar de coluna e carimba o funil dela. Este campo
   * decide sozinho só quando não há coluna, e aí o card nasce na raia padrão
   * do quadro escolhido.
   *
   * Nulo = o quadro padrão da empresa, que é como sempre foi.
   */
  @ForeignKey(() => Pipeline)
  @AllowNull(true)
  @Column
  pipelineId: number | null;

  @BelongsTo(() => Pipeline, "pipelineId")
  pipeline: Pipeline;

  /**
   * Por qual número o cliente resgata — o `wa.me` do botão e a conexão em que
   * o atendimento nasce. Nula = a conexão padrão da empresa.
   *
   * Importa porque a Ritech tem duas conexões (Varejo e Atacado): mandar o
   * cupom do balcão do varejo para o número do atacado abriria a conversa no
   * lugar errado.
   */
  @ForeignKey(() => Whatsapp)
  @AllowNull(true)
  @Column
  whatsappId: number | null;

  @BelongsTo(() => Whatsapp, "whatsappId")
  whatsapp: Whatsapp;

  /**
   * O número do `wa.me` do botão de resgate, com DDI e sem pontuação.
   *
   * Não sai da conexão porque a conexão não guarda número: no canal oficial há
   * só o `officialPhoneNumberId`, e o número real vem da Graph API. Vazio = a
   * tela mostra o código sem o botão.
   */
  @AllowNull(true)
  @Column
  redeemPhone: string | null;

  @Column
  title: string;

  @AllowNull(true)
  @Column
  subtitle: string | null;

  /**
   * O consentimento embaixo do formulário — a base legal da LGPD para usar o
   * telefone em remarketing depois. Editável pela loja, porque quem responde
   * pelo dado é ela.
   */
  @AllowNull(true)
  @Column
  consentText: string | null;

  /**
   * A frase que o botão "Resgatar no WhatsApp" deixa pronta para o cliente
   * enviar. `{{cupom}}` e `{{premio}}` são trocados no envio.
   *
   * Ela é também o marcador de origem: o detector que já existe
   * (`LeadOriginRules`) reconhece frases repetidas na primeira mensagem e
   * atribui a campanha sozinho.
   */
  @AllowNull(true)
  @Column
  whatsappMessage: string | null;

  @Default("#682EE3")
  @Column
  primaryColor: string;

  /**
   * Pedir e-mail no formulário. Medido em 2026-08-27: **0 dos 93.697 contatos**
   * têm e-mail, e o CRM não envia e-mail em lugar nenhum — este campo é a
   * primeira coisa a alimentar aquela coluna, para exportar/remarketing fora
   * daqui.
   */
  @Default(true)
  @Column
  requireEmail: boolean;

  /**
   * Horas até a mesma pessoa poder girar de novo. **Nulo = uma vez só, para
   * sempre**, que é o padrão.
   */
  @AllowNull(true)
  @Column
  cooldownHours: number | null;

  /** Validade do cupom em dias, a partir do giro. Nulo = não vence. */
  @AllowNull(true)
  @Column
  couponValidityDays: number | null;

  /**
   * Convidar para avaliar a loja no Google ANTES do cadastro.
   *
   * Ligado, o cliente vê primeiro o convite; o clique abre o perfil numa aba
   * nova e libera o formulário no mesmo gesto. Desligado, cai direto no
   * cadastro.
   *
   * **Não há como verificar que a pessoa avaliou** — o Google não devolve nada
   * a quem a mandou até lá. Por isso o passo é de experiência e não de
   * permissão, e o `GirarRoletaService` não sabe que ele existe. Ver
   * `helpers/avaliacaoDoGoogle`.
   */
  @Default(false)
  @Column
  googleReviewEnabled: boolean;

  /**
   * Para onde o botão leva. Fica na CAMPANHA e não na empresa porque é aqui
   * que o interruptor mora, e porque uma loja com duas unidades tem um perfil
   * do Google para cada.
   *
   * Vazio com o interruptor ligado **não mostra o passo**: o botão sem destino
   * bloquearia o cadastro atrás de si.
   */
  @AllowNull(true)
  @Column
  googleReviewUrl: string | null;

  /**
   * Segundos entre o toque em "Avaliar no Google" e a pergunta "Você conseguiu
   * nos avaliar?". Zero = pergunta na hora. Trava de tempo, não de verdade:
   * ninguém consegue conferir a avaliação, e o prêmio não depende dela.
   */
  @Default(30)
  @Column
  googleReviewWaitSeconds: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @HasMany(() => RoulettePrize, "rouletteId")
  prizes: RoulettePrize[];

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default Roulette;
