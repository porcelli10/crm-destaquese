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

import Company from "./Company";

/**
 * Para onde esta empresa manda as conversões: dataset (pixel) do Gerenciador
 * de Eventos + o token que escreve nele.
 *
 * É o caminho que não depende de App Review — o token do Gerenciador de
 * Eventos já pode gravar no dataset dele. Quando não existe registro, o envio
 * cai no caminho oficial (dataset criado na WABA, token da integração de
 * Anúncios).
 *
 * O `accessToken` NUNCA sai por API, nem para admin: quem o tiver grava
 * eventos falsos no dataset de anúncios da empresa, que é o que decide para
 * quem a Meta mostra os anúncios dela. Mesma regra do `MetaCredential`.
 */
@Table({ tableName: "MetaConversionConfigs" })
class MetaConversionConfig extends Model<MetaConversionConfig> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  // Nome do destino ("Conversão venda"); a empresa pode ter vários (14/10/2026).
  @Column
  name: string;

  @Column
  datasetId: string;

  @Column(DataType.TEXT)
  accessToken: string;

  @Default(true)
  @Column
  active: boolean;

  @Column
  lastEventAt: Date;

  @Column(DataType.TEXT)
  lastError: string;

  // Valor médio da venda: usado quando o card fecha sem valor lançado (10/10/2026).
  @Column(DataType.DECIMAL(10, 2))
  defaultValue: number;

  // "whatsapp" (evento de conversa, padrão) ou "crm" (evento de CRM casado
  // por telefone/e-mail — para pixel sem conta do WhatsApp vinculada). 05/11/2026.
  @Default("whatsapp")
  @Column
  sendMode: string;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default MetaConversionConfig;
