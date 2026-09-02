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
  AllowNull,
  Unique,
  DataType
} from "sequelize-typescript";

import Company from "./Company";

/**
 * A conta de SMS do PRÓPRIO cliente, conectada ao CRM (BYOA).
 *
 * Uma por empresa. Ver a migration `20260825160000-create-sms-integrations`
 * para o porquê de o dinheiro não passar mais pela Destaque-se.
 *
 * **`apiKey` nunca sai por API** — quem monta a resposta expõe só `hasKey`.
 */
@Table({ tableName: "SmsIntegrations" })
class SmsIntegration extends Model<SmsIntegration> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @Unique
  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @Default("comtele")
  @AllowNull(false)
  @Column(DataType.STRING)
  provider: string;

  @AllowNull(false)
  @Column(DataType.TEXT)
  apiKey: string;

  @Column(DataType.STRING)
  senderName: string | null;

  /**
   * A rota de envio da Comtele. Obrigatoria no envio da API nova, e os
   * valores sao da CONTA — ver a migration 20260825190000. Nula = ainda nao
   * escolhida, e o envio recusa com o motivo na tela.
   */
  @Column(DataType.INTEGER)
  routeId: number | null;

  /** O nome copiado no instante da escolha, para a tela nao consultar o provedor. */
  @Column(DataType.STRING)
  routeName: string | null;

  @Default(true)
  @AllowNull(false)
  @Column
  active: boolean;

  @Column(DataType.TEXT)
  lastError: string | null;

  /**
   * O token do endereço de webhook — 128 bits, não enumerável.
   *
   * É o que o provedor apresenta ao devolver o status; ver a migration
   * `20260902120100`. Nulo só existe entre a criação da linha e a primeira
   * leitura da tela, que o preenche.
   */
  @Column(DataType.STRING)
  webhookToken: string | null;

  @Column(DataType.DATE)
  lastCheckedAt: Date | null;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default SmsIntegration;
