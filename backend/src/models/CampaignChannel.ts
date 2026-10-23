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
  Default,
  DataType
} from "sequelize-typescript";
import Campaign from "./Campaign";

/**
 * Um canal de uma campanha, com o texto e a hora dele.
 *
 * Ver a migration `20260901140000-create-campaign-channels` para o porquê de
 * ser uma tabela e não colunas em `Campaigns`.
 */
@Table({ tableName: "CampaignChannels" })
class CampaignChannel extends Model<CampaignChannel> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Campaign)
  @Column
  campaignId: number;

  @BelongsTo(() => Campaign)
  campaign: Campaign;

  /** `whatsapp` | `sms` | `email` — a lista fechada vive em `canaisDaCampanha` */
  @Column
  channel: string;

  /** a ordem na tela; quem manda no horário é o `delayMinutes` */
  @Default(0)
  @Column
  position: number;

  /** minutos depois do INÍCIO da campanha; o primeiro canal é 0 */
  @Default(0)
  @Column
  delayMinutes: number;

  /** texto do SMS, corpo do e-mail; vazio no template do WhatsApp */
  @Column
  message: string;

  /** só o e-mail tem */
  @Column
  subject: string;

  /** só o WhatsApp oficial tem */
  @Column
  templateName: string;

  @Column
  templateLanguage: string;

  /**
   * As variáveis {{n}} do template, em JSON:
   * `{ "1": { origem: "contato", campo: "primeiroNome", padrao: "cliente" } }`.
   *
   * Sem elas o disparo mandava o template SEM parâmetro nenhum, e a Meta
   * recusa (132000) — os 15 templates com variável simplesmente não podiam
   * ser usados numa campanha. As regras estão em
   * `helpers/variaveisDaCampanha`.
   */
  @Column
  templateVariables: string;

  /**
   * A mídia do CABEÇALHO do template (imagem, vídeo ou PDF), da biblioteca de
   * mídia da empresa. Só o WhatsApp oficial, e só quando o template aprovado
   * tem cabeçalho de mídia — a Meta recusa (132012) a falta e o excesso.
   */
  @Column
  headerMediaId: number | null;

  /**
   * Os cards de um template de carrossel, em JSON — ver a migration
   * `add-carousel-cards-to-campaign-channels` e `helpers/canaisDaCampanha`.
   * NULO = o template não é carrossel.
   */
  @Column(DataType.TEXT)
  carouselCards: string | null;

  /** O id desse arquivo NA META — cache de 30 dias, não dado. */
  @Column
  headerMetaMediaId: string | null;

  @Column
  headerMetaMediaAt: Date | null;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default CampaignChannel;
