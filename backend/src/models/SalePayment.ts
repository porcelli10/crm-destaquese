import {
  Table, Column, CreatedAt, UpdatedAt, Model, PrimaryKey, AutoIncrement,
  DataType, ForeignKey, BelongsTo, Default
} from "sequelize-typescript";
import Sale from "./Sale";

/**
 * Uma fatia do pagamento da venda. Uma venda pode ter N pagamentos com
 * métodos diferentes ("metade PIX, metade dinheiro").
 */
@Table({ tableName: "SalePayments" })
class SalePayment extends Model<SalePayment> {
  @PrimaryKey
  @AutoIncrement
  @Column
  id: number;

  @ForeignKey(() => Sale)
  @Column
  saleId: number;

  @BelongsTo(() => Sale)
  sale: Sale;

  // "dinheiro" | "pix" | "cartao_debito" | "cartao_credito" | "fiado" | "outros"
  @Column(DataType.STRING)
  method: string;

  @Default(0)
  @Column(DataType.DECIMAL(10, 2))
  amount: number;

  @Column(DataType.STRING)
  notes: string;

  @CreatedAt
  createdAt: Date;

  @UpdatedAt
  updatedAt: Date;
}

export default SalePayment;
