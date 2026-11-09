import {
  Table, Column, CreatedAt, UpdatedAt, Model, PrimaryKey, AutoIncrement,
  DataType, ForeignKey, BelongsTo, Default
} from "sequelize-typescript";
import Company from "./Company";

/**
 * Configuração fiscal da empresa (NFS-e, padrão nacional). Ver a migration.
 *
 * `certificadoPfx` e `certificadoSenha` são CIFRADOS e **nunca saem por API**
 * — quem monta a resposta é o `paraTela` do `ConfiguracaoFiscalService`.
 */
@Table({ tableName: "FiscalSettings" })
class FiscalSetting extends Model<FiscalSetting> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @Default("homologacao")
  @Column(DataType.STRING)
  ambiente: string;

  @Column(DataType.STRING)
  cnpj: string;

  @Column(DataType.STRING)
  inscricaoMunicipal: string;

  @Column(DataType.STRING)
  codigoMunicipio: string;

  @Column(DataType.INTEGER)
  simplesNacional: number;

  @Column(DataType.INTEGER)
  regimeApuracaoSN: number;

  @Default(0)
  @Column(DataType.INTEGER)
  regimeEspecial: number;

  @Default("1")
  @Column(DataType.STRING)
  serieDps: string;

  @Default(1)
  @Column(DataType.BIGINT)
  proximoNumeroDps: number;

  @Column(DataType.STRING)
  codigoServico: string;

  @Column(DataType.STRING)
  codigoServicoMunicipal: string;

  @Column(DataType.TEXT)
  descricaoServico: string;

  @Column(DataType.DECIMAL(5, 2))
  aliquotaIss: number;

  @Column(DataType.TEXT)
  certificadoPfx: string;

  @Column(DataType.TEXT)
  certificadoSenha: string;

  @Column(DataType.STRING)
  certificadoTitular: string;

  @Column(DataType.STRING)
  certificadoCnpj: string;

  @Column(DataType.DATE)
  certificadoValidoAte: Date;

  @Column(DataType.DATE)
  certificadoEnviadoEm: Date;

  /** Atendente (não admin) emite, consulta e envia a nota. Cancelar é sempre admin. */
  @Default(false)
  @Column(DataType.BOOLEAN)
  permitirAtendentes: boolean;

  /** Template aprovado que leva o PDF da nota fora da janela de 24h. Nulo = não configurado. */
  @Column(DataType.STRING)
  templateNotaNome: string;

  @Default("pt_BR")
  @Column(DataType.STRING)
  templateNotaIdioma: string;

  /** tribISSQN: 1 tributável, 2 imunidade, 4 não incidência. */
  @Default(1)
  @Column(DataType.INTEGER)
  tributacaoIss: number;

  @Column(DataType.INTEGER)
  tipoImunidade: number;

  /** Tomador EMPRESA retém o ISS (tpRetISSQN = 2). Pessoa física nunca retém. */
  @Default(false)
  @Column(DataType.BOOLEAN)
  issRetidoPeloTomador: boolean;

  @Column(DataType.STRING)
  codigoNbs: string;

  /** % aproximado dos tributos do Simples Nacional (Lei 12.741, pTotTribSN). */
  @Column(DataType.DECIMAL(5, 2))
  percentualTributosSN: number;

  /** Grupo IBS/CBS (reforma). Os três nulos = o grupo não vai no XML. */
  @Column(DataType.STRING)
  ibsCbsCst: string;

  @Column(DataType.STRING)
  ibsCbsClassTrib: string;

  @Column(DataType.STRING)
  ibsCbsIndOp: string;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default FiscalSetting;
