import {
  Table,
  Column,
  CreatedAt,
  UpdatedAt,
  Model,
  PrimaryKey,
  AutoIncrement,
  DataType,
  ForeignKey,
  BelongsTo,
  HasMany,
  Default
} from "sequelize-typescript";
import Company from "./Company";
import StockMovement from "./StockMovement";

/**
 * Produto ou peça do catálogo da loja.
 *
 * `stock` é o saldo de trabalho e só deve ser alterado por `MoveStockService`,
 * com `UPDATE` condicional. Quem escrever `produto.stock = x; produto.save()`
 * em algum lugar reabre a corrida que o serviço fecha — ver o comentário lá.
 */
@Table({ tableName: "Products" })
class Product extends Model<Product> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Company)
  @Column
  companyId: number;

  @BelongsTo(() => Company)
  company: Company;

  @Column(DataType.STRING)
  name: string;

  @Column(DataType.STRING)
  sku: string;

  @Column(DataType.STRING)
  barcode: string;

  @Column(DataType.STRING)
  category: string;

  @Default("UN")
  @Column(DataType.STRING)
  unit: string;

  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  costPrice: number;

  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  salePrice: number;

  /**
   * Custo MÉDIO ponderado, recalculado a cada compra recebida. Diferente de
   * `costPrice`, que é o valor que o lojista digitou no cadastro: sem o médio,
   * a margem sai errada toda vez que o fornecedor muda de preço.
   */
  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  avgCost: number;

  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  stock: number;

  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  minStock: number;

  /**
   * Saldo da mesma peça nas OUTRAS unidades da loja, consultado sob demanda.
   *
   * **`null` = nunca consultado**, e isso é diferente de zero (consultado, e
   * não tem em nenhuma outra unidade). Nunca some este valor ao `stock`: o
   * `stock` é o que está NESTA prateleira, e é ele que decide o `available`
   * do agente e a baixa pela O.S.
   */
  @Column(DataType.DECIMAL(10, 2))
  stockOtherUnits: number;

  /** Quando a linha acima foi consultada. Ver a migration para o porquê. */
  @Column
  stockOtherUnitsAt: Date;

  /**
   * Este produto tem saldo de verdade? `true` = zerado é "em falta";
   * `false` = saldo não diz nada (peça por encomenda); `null` = segue a regra
   * da empresa (`controlaEstoque` na busca do agente). Gravado pela
   * sincronização a partir de `StockIntegrations.stockGroups`.
   */
  @Column(DataType.BOOLEAN)
  tracksStock: boolean | null;

  // "peca" | "servico" — serviço não controla saldo.
  @Default("peca")
  @Column(DataType.STRING)
  type: string;

  // Fiscais: sem uso enquanto não houver emissão de nota, mas nascem junto
  // para não obrigar a repassar o catálogo inteiro depois.
  @Column(DataType.STRING)
  ncm: string;

  @Column(DataType.STRING)
  origin: string;

  @Column(DataType.TEXT)
  notes: string;

  /**
   * Modelos de aparelho que a peça serve, extraídos do nome (ver
   * `StockServices/extrairModelos`). Nulo = ainda não extraído; `[]` =
   * extraído e a peça não é de modelo específico (ferramenta, cabo avulso).
   */
  @Column(DataType.JSONB)
  compatibleModels: string[] | null;

  /**
   * Prazo estimado do serviço ("1 hora", "15 dias"), vindo da origem (VIRABC).
   * Nulo = a origem não informou.
   */
  @Column(DataType.STRING)
  leadTime: string | null;

  /**
   * O que a origem escreveu no lugar do preço ("CONSULTAR", "NÃO TEM"). Nulo =
   * o preço é o número de `salePrice`.
   */
  @Column(DataType.STRING)
  priceText: string | null;

  @Default(true)
  @Column
  active: boolean;

  @HasMany(() => StockMovement)
  movements: StockMovement[];

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default Product;
