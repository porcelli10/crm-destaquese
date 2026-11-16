import Tag from "../../models/Tag";
import { QueryTypes } from "sequelize";
import TicketTag from "../../models/TicketTag";
import AppError from "../../errors/AppError";
import { ehEtiquetaDeSuporte } from "../../helpers/etiquetaDeSuporte";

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
  // A etiqueta "Suporte" é a fila da aba Suporte: sem ela a aba some e o
  // agente de IA não tem para onde transferir (2026-10-17).
  if (ehEtiquetaDeSuporte(tag.name)) {
    throw new AppError("ERR_SUPPORT_TAG_LOCKED", 400);
  }

  if (Number(tag.kanban) === 1) {
    /*
     * Conta só o card que o QUADRO mostra — a mesma régua do
     * `ListTicketsServiceKanban`. Atendimento `importedHistory` (o "excluir
     * cards sem apagar a conversa") e o fechado sem mensagem e sem funil
     * ficam escondidos; contá-los dizia "ainda tem 5 cards" numa coluna que
     * aparece vazia, sem como movê-los (Empresa 1, 2026-11-16). O vínculo
     * deles sai em cascata com a coluna; a conversa fica.
     */
    const [{ cards }] = await TicketTag.sequelize!.query<{ cards: number }>(
      `SELECT CAST(count(*) AS int) AS cards
         FROM "TicketTags" tt
         JOIN "Tickets" t ON t."id" = tt."ticketId"
        WHERE tt."tagId" = :tagId
          AND t."companyId" = :companyId
          AND NOT t."importedHistory"
          AND (t."status" <> 'closed'
               OR t."pipelineId" IS NOT NULL
               OR EXISTS (SELECT 1 FROM "Messages" m
                           WHERE m."ticketId" = t."id"
                             AND m."companyId" = t."companyId"))`,
      { replacements: { tagId: tag.id, companyId }, type: QueryTypes.SELECT }
    );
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
