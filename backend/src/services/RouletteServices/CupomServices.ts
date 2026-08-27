import AppError from "../../errors/AppError";
import RouletteSpin from "../../models/RouletteSpin";
import Roulette from "../../models/Roulette";
import User from "../../models/User";
import { normalizarCodigoDeCupom } from "../../helpers/codigoDeCupom";

export interface CupomNaTela {
  id: number;
  couponCode: string;
  prizeLabel: string;
  name: string;
  phone: string;
  status: string;
  expiresAt: Date | null;
  redeemedAt: Date | null;
  redeemedBy: string | null;
  roleta: string | null;
  createdAt: Date;
  /** Já venceu, contado agora — não é o `status` gravado. Ver abaixo. */
  vencido: boolean;
}

const paraTela = (giro: RouletteSpin): CupomNaTela => ({
  id: giro.id,
  couponCode: giro.couponCode as string,
  prizeLabel: giro.prizeLabel,
  name: giro.name,
  phone: giro.phone,
  status: giro.status,
  expiresAt: giro.expiresAt,
  redeemedAt: giro.redeemedAt,
  redeemedBy: (giro as any).redeemedBy?.name || null,
  roleta: (giro as any).roulette?.name || null,
  createdAt: giro.createdAt,
  vencido: !!giro.expiresAt && new Date(giro.expiresAt).getTime() < Date.now()
});

/**
 * Acha o cupom pelo código, sem consumir nada.
 *
 * CONSULTAR E RESGATAR SÃO DUAS OPERAÇÕES, e essa separação é o desenho: no
 * balcão o atendente digita o código para ver O QUE É antes de entregar o
 * brinde. Se o ato de olhar já marcasse como resgatado, um cliente que
 * desistisse — ou um código digitado errado que casasse com outro — queimaria
 * um cupom que ninguém usou, sem volta.
 *
 * O `companyId` entra na BUSCA, não numa conferência depois: sem ele, um
 * código de outro cliente do CRM seria encontrado e o atendente veria o nome de
 * uma pessoa que não é da loja dele.
 */
export const ConsultarCupomService = async (
  codigo: string,
  companyId: number
): Promise<CupomNaTela> => {
  const couponCode = normalizarCodigoDeCupom(codigo);
  if (!couponCode) throw new AppError("ERR_COUPON_NOT_FOUND", 404);

  const giro = await RouletteSpin.findOne({
    where: { couponCode, companyId },
    include: [
      { model: Roulette, as: "roulette", attributes: ["name"] },
      { model: User, as: "redeemedBy", attributes: ["name"] }
    ]
  });

  if (!giro) throw new AppError("ERR_COUPON_NOT_FOUND", 404);

  return paraTela(giro);
};

/**
 * Marca o cupom como entregue.
 *
 * ## A trava é uma condição no WHERE, não um `if`
 *
 * ```ts
 * RouletteSpin.update({...}, { where: { id, status: "pendente" } })
 * ```
 *
 * Zero linhas afetadas quer dizer que alguém já resgatou entre a consulta e o
 * clique. Ler-comparar-gravar deixaria uma janela em que dois atendentes, nos
 * dois caixas, entregam o mesmo brinde — e é justamente o cenário de uma loja
 * movimentada. Mesma técnica do `MoveStockService` e do
 * `SmsBalanceService.debitar`.
 *
 * ## O vencimento é conferido AQUI, e não por um job
 *
 * `status` continua `pendente` num cupom vencido, de propósito: um job noturno
 * carimbando `expirado` seria mais um processo para manter vivo, e no minuto
 * seguinte à virada do dia ele ainda não teria rodado. A pergunta "venceu?" é
 * uma comparação de datas feita no instante em que alguém tenta usar — o único
 * instante em que ela importa.
 */
export const RedeemCouponService = async (
  codigo: string,
  companyId: number,
  userId: number
): Promise<CupomNaTela> => {
  const couponCode = normalizarCodigoDeCupom(codigo);
  if (!couponCode) throw new AppError("ERR_COUPON_NOT_FOUND", 404);

  const giro = await RouletteSpin.findOne({
    where: { couponCode, companyId }
  });

  if (!giro) throw new AppError("ERR_COUPON_NOT_FOUND", 404);

  if (giro.status === "resgatado") {
    throw new AppError("ERR_COUPON_ALREADY_REDEEMED", 409);
  }

  if (giro.expiresAt && new Date(giro.expiresAt).getTime() < Date.now()) {
    throw new AppError("ERR_COUPON_EXPIRED", 409);
  }

  const [afetadas] = await RouletteSpin.update(
    {
      status: "resgatado",
      redeemedAt: new Date(),
      redeemedByUserId: userId
    } as any,
    { where: { id: giro.id, status: "pendente" } }
  );

  if (!afetadas) throw new AppError("ERR_COUPON_ALREADY_REDEEMED", 409);

  return ConsultarCupomService(couponCode, companyId);
};
