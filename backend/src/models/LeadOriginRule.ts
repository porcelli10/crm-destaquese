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

import Company from "./Company";
import User from "./User";

/**
 * Uma frase que identifica a origem do lead, já decidida por uma pessoa.
 *
 * As sugestões NÃO moram aqui — são calculadas na hora a partir das mensagens
 * (`SugerirMarcadoresService`). Uma linha só existe depois que alguém
 * confirmou ou ignorou a frase na tela.
 */
@Table({ tableName: "LeadOriginRules" })
class LeadOriginRule extends Model<LeadOriginRule> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  // A frase normalizada (minúsculas, sem acento, espaços colapsados). É por
  // ela que a mensagem recebida é comparada — ver `helpers/marcadorDeOrigem`.
  @Column(DataType.TEXT)
  marcador: string;

  // O texto como chegou, para a tela mostrar algo legível.
  @Column(DataType.TEXT)
  exemplo: string;

  @Column
  plataforma: string;

  @Column
  campanha: string;

  // "confirmada" | "ignorada"
  @Column
  status: string;

  @ForeignKey(() => User)
  @Column
  confirmedByUserId: number;

  @BelongsTo(() => User)
  confirmedBy: User;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default LeadOriginRule;
