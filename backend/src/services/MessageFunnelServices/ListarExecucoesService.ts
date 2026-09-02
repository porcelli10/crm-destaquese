import Contact from "../../models/Contact";
import MessageFunnelRun from "../../models/MessageFunnelRun";
import Tag from "../../models/Tag";
import Ticket from "../../models/Ticket";

/**
 * O que os funis fizeram: uma linha por execução, mais recente primeiro.
 *
 * É a resposta para "este lead já entrou no funil?" e "por que ele parou no
 * passo 2?" — as duas perguntas que hoje só o log do container responde, e o
 * log some. Mesma razão da gaveta de execuções das automações.
 *
 * A empresa vem do TOKEN, nunca da query: aceitar um `companyId` daí deixaria
 * qualquer usuário logado ler o que os funis de outro cliente do CRM fizeram,
 * com o nome dos contatos dele junto.
 */
const ListarExecucoesService = async ({
  companyId,
  funnelId,
  status,
  pageNumber = 1
}: {
  companyId: number;
  funnelId?: number | string | null;
  status?: string | null;
  pageNumber?: number;
}): Promise<{ execucoes: MessageFunnelRun[]; count: number; hasMore: boolean }> => {
  const limit = 30;
  const offset = limit * (Number(pageNumber) - 1);

  const where: any = { companyId };

  if (funnelId) where.funnelId = funnelId;

  /* Lista fechada: valor de fora é ignorado, nunca repassado. */
  if (status && ["andando", "concluido", "parado"].includes(String(status))) {
    where.status = status;
  }

  const { count, rows } = await MessageFunnelRun.findAndCountAll({
    where,
    limit,
    offset,
    order: [["createdAt", "DESC"]],
    include: [
      {
        model: Ticket,
        attributes: ["id", "uuid"],
        include: [{ model: Contact, attributes: ["id", "name", "number"] }]
      },
      { model: Tag, attributes: ["id", "name", "color"] }
    ]
  });

  return { execucoes: rows, count, hasMore: count > offset + rows.length };
};

export default ListarExecucoesService;
