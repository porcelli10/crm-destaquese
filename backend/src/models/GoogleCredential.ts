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
  DataType,
  Default
} from "sequelize-typescript";

import Company from "./Company";

/**
 * Autorização de leitura da agenda do Google, uma por empresa.
 *
 * `refreshToken` é a credencial de verdade — não vence sozinho e dá acesso
 * contínuo à agenda de um terceiro. Ele NUNCA sai por API; qualquer rota que
 * devolva esta entidade tem de filtrá-lo (mesma regra do MetaCredential).
 *
 * `accessToken` é só cache: vale ~1h e é regerado a partir do refresh.
 */
@Table({ tableName: "GoogleCredentials" })
class GoogleCredential extends Model<GoogleCredential> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @Column
  googleEmail: string;

  @Column(DataType.TEXT)
  refreshToken: string;

  @Column(DataType.TEXT)
  accessToken: string;

  @Column
  expiresAt: Date;

  @Default("primary")
  @Column
  calendarId: string;

  /**
   * O que a conta concedeu de verdade, como o Google devolveu. Nulo = conexão
   * anterior a 2026-08-20, quando só se pedia leitura — e nulo conta como
   * leitura, nunca como escrita.
   */
  @Column(DataType.TEXT)
  scopes: string;

  /**
   * Fuso da agenda escolhida. É o que decide a que horas o compromisso cai, e
   * nesta conta ele varia entre os clientes (São Paulo, Cuiabá, Campo Grande,
   * Boa Vista).
   */
  @Column
  calendarTimeZone: string;

  /**
   * Nome da agenda escolhida, copiado no ato da escolha. É o que a aba
   * Agendamentos mostra à empresa ("Agenda: ‹nome›") sem precisar listar as 80
   * agendas da conta — essa lista virou exclusiva da tela central da Empresa 1.
   */
  @Column
  calendarName: string;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default GoogleCredential;
