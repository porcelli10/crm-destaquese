import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import { logger } from "../../utils/logger";
import EmitTicketUpdate from "../TicketServices/EmitTicketUpdate";
import ManterUmaEtiquetaPorGrupo from "./ManterUmaEtiquetaPorGrupoService";
import { reagirAEtiquetasDoAtendimento } from "../TicketServices/EtiquetaQuePausaAgenteService";

/** Mesma cor padrão do AddTagToContactService (tag criada pela API externa). */
export const COR_PADRAO_DA_TAG = "#5C59A0";

/**
 * Põe a etiqueta `nome` num atendimento JÁ CONHECIDO (o ticket que acabou de
 * receber uma mensagem do sistema). Se a etiqueta não existir na empresa, é
 * criada (etiqueta comum, não coluna do Kanban). Segue as mesmas regras de
 * quem etiqueta pela tela ou pela automação: uma etiqueta por grupo e a
 * etiqueta que pausa/retoma o agente.
 *
 * Best-effort: NUNCA lança — a etiqueta é metadado; perder a mensagem que a
 * motivou por causa dela seria pior. Devolve se pôs (true) ou não.
 *
 * Primeiro uso: pós-venda do GestãoClick ("Pós Venda", Rei do Celular 11/11).
 */
const EtiquetarAtendimentoService = async ({
  ticketId,
  companyId,
  nome
}: {
  ticketId: number;
  companyId: number;
  nome: string;
}): Promise<boolean> => {
  const nomeLimpo = String(nome ?? "").trim();
  if (!nomeLimpo || !ticketId) return false;
  try {
    // só etiqueta comum, nunca a coluna de mesmo nome (28/11/2026, ver AddTagToContactService)
    let tag = await Tag.findOne({ where: { name: nomeLimpo, companyId, kanban: 0 } });
    if (!tag) {
      tag = await Tag.create({
        name: nomeLimpo,
        color: COR_PADRAO_DA_TAG,
        companyId,
        kanban: 0
      } as any);
    }

    const ja = await TicketTag.findOne({ where: { ticketId, tagId: tag.id } });
    if (!ja) {
      await TicketTag.create({ ticketId, tagId: tag.id } as any);
      const tiradasPeloGrupo = await ManterUmaEtiquetaPorGrupo({
        ticketId,
        companyId,
        adicionadas: [tag.id]
      });
      await reagirAEtiquetasDoAtendimento({
        ticketId,
        companyId,
        adicionadas: [tag.id],
        removidas: tiradasPeloGrupo
      });
    }
    await EmitTicketUpdate(ticketId, companyId);
    return true;
  } catch (err) {
    logger.warn(
      `[etiquetar] empresa ${companyId}: não foi possível pôr "${nomeLimpo}" no ticket ${ticketId}: ${
        (err as Error)?.message || err
      }`
    );
    return false;
  }
};

export default EtiquetarAtendimentoService;
