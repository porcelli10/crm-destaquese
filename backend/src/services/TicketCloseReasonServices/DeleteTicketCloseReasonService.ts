import AppError from "../../errors/AppError";
import TicketCloseReason from "../../models/TicketCloseReason";

interface Request {
  companyId: number;
  reasonId: string | number;
}

/**
 * DESATIVA, não apaga — a mesma régua de `Products`.
 *
 * Apagar de verdade zeraria o `closeReasonId` dos atendimentos já fechados por
 * este motivo (a FK é `SET NULL`), e com ele o filtro do relatório deixaria de
 * encontrá-los: o gráfico ainda mostraria a barra (o nome está copiado na
 * linha), mas clicar no filtro devolveria vazio. Desativado some do modal de
 * finalizar e continua explicando o que já aconteceu.
 */
const DeleteTicketCloseReasonService = async ({
  companyId,
  reasonId
}: Request): Promise<TicketCloseReason> => {
  const reason = await TicketCloseReason.findOne({
    where: { id: reasonId, companyId }
  });
  if (!reason) throw new AppError("ERR_CLOSE_REASON_NOT_FOUND", 404);

  await reason.update({ active: false });
  return reason;
};

export default DeleteTicketCloseReasonService;
