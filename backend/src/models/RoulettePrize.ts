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
  AllowNull
} from "sequelize-typescript";
import Roulette from "./Roulette";

/**
 * Uma fatia da roleta.
 *
 * O sorteio é PONDERADO: o `weight` é o que separa "10% de desconto" (que pode
 * sair sempre) de "um fone de ouvido" (que sai uma vez a cada duzentas). Uma
 * roleta de fatias iguais é uma promessa de prejuízo — quem desenha o cartaz
 * pensa em seis prêmios, e sem peso cada um sai 16,7% das vezes, o caro
 * incluído.
 */
@Table
class RoulettePrize extends Model<RoulettePrize> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Roulette)
  @Column
  rouletteId: number;

  @BelongsTo(() => Roulette, "rouletteId")
  roulette: Roulette;

  @Column
  label: string;

  /**
   * Peso RELATIVO, não porcentagem: porcentagem obriga a somar 100 na tela, e
   * uma soma que não fecha é um estado inválido que alguém salva sem perceber.
   *
   * Zero é legítimo e quer dizer "está no cartaz, mas não sai" — serve para
   * acabar com um brinde sem tirá-lo do desenho no meio da campanha.
   */
  @Default(1)
  @Column
  weight: number;

  @Default("#682EE3")
  @Column
  color: string;

  /** Quantos existem. **Nulo = ilimitado**, que é diferente de zero (acabou). */
  @AllowNull(true)
  @Column
  stock: number | null;

  @Default(0)
  @Column
  stockUsed: number;

  /**
   * "Não foi dessa vez."
   *
   * Não é um prêmio de rótulo triste: não gera cupom, não desconta estoque e
   * não promete nada. Tratá-la como prêmio faria a loja receber gente no balcão
   * pedindo para resgatar o nada.
   */
  @Default(false)
  @Column
  isLose: boolean;

  @Default(0)
  @Column
  position: number;

  @Default(true)
  @Column
  active: boolean;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default RoulettePrize;
