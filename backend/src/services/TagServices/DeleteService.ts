import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import AppError from "../../errors/AppError";

const DeleteService = async (
  id: string | number,
  companyId: number
): Promise<void> => {
  const tag = await Tag.findOne({
    where: { id, companyId }
  });

  if (!tag) {
    throw new AppError("ERR_NO_TAG_FOUND", 404);
  }

  /*
   * COLUNA do funil só sai vazia.
   *
   * O vínculo card↔coluna e as automações da coluna caem em cascata no
   * banco: os cards voltavam para "Em aberto" sem linha do tempo, sem
   * `on_leave` e — o pior — sem retomar o agente de IA de quem estava numa
   * coluna que o mantinha pausado, e a coluna que o destravaria já não existia.
   * Movendo os cards antes (a ação em lote do quadro faz isso), cada um passa
   * pelo caminho que registra e avisa.
   */
  if (Number(tag.kanban) === 1) {
    const cards = await TicketTag.count({ where: { tagId: tag.id } });
    if (cards > 0) {
      throw new AppError(
        `Esta coluna ainda tem ${cards} card(s). Mova-os para outra coluna antes de excluir.`,
        409
      );
    }
  }

  await tag.destroy();
};

export default DeleteService;
