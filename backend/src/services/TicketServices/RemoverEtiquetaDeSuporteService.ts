import Tag from "../../models/Tag";
import Ticket from "../../models/Ticket";
import TicketTag from "../../models/TicketTag";
import TicketEvent from "../../models/TicketEvent";
import EmitTicketUpdate from "./EmitTicketUpdate";
import RegistrarEventoDoTicketService from "../TicketEventServices/RegistrarEventoDoTicketService";
import { NOME_DA_ETIQUETA_DE_SUPORTE } from "../../helpers/etiquetaDeSuporte";
import { logger } from "../../utils/logger";

// O nome da etiqueta mora em `helpers/etiquetaDeSuporte`, para quem só precisa
// dele não carregar os models junto. Reexportado aqui porque é daqui que o
// resto do sistema sempre o importou — a mesma solução do
// `brazilianNumberVariants` em `FindContactByNumber`.
export { NOME_DA_ETIQUETA_DE_SUPORTE } from "../../helpers/etiquetaDeSuporte";

/** Quantos `column_changed` olhar para trás procurando a entrada no Suporte. */
const EVENTOS_PARA_TRAS = 20;

interface EtapaRestaurada {
  id: number;
  name: string;
}

/**
 * O card ficou SEM coluna nenhuma ao sair do Suporte? Então devolve a etapa de
 * funil em que ele estava ANTES de entrar no Suporte.
 *
 * ## Por que isso precisa existir
 *
 * Duas regras certas sozinhas se anulavam nesta ordem:
 *
 * 1. Trocar de coluna tira o card de TODAS e o põe em UMA
 *    (`SetTicketKanbanColumnService`). Mandar para o Suporte apaga "Agendado".
 * 2. Aceitar/devolver/finalizar tira a etiqueta de Suporte (aqui), para a
 *    coluna não virar depósito de atendimento que já tem dono.
 *
 * Quem agendou e depois foi transferido chegava ao passo 2 sem nenhuma outra
 * coluna: o card caía na raia padrão do quadro — a tal **"Em aberto"** —, e o
 * quadro passava a dizer que aquele lead não tinha etapa nenhuma. Caso Daniel
 * (ticket 115025, cliente principal, 23/09/2026): agendou dia 20, foi para
 * Suporte no dia 23 por dúvida de cobrança, e sumiu da coluna Agendado no
 * instante em que o Fabio aceitou o atendimento pelo celular.
 *
 * O comentário do aceite sempre disse "só a etiqueta de Suporte, porque apagar
 * as outras jogaria fora onde o lead estava" — a intenção estava certa, só que
 * a etapa já tinha sido apagada um passo antes. Aqui ela volta.
 *
 * ## De onde vem a etapa anterior
 *
 * Da linha do tempo (`TicketEvents.column_changed`), que guarda o `fromTagId`
 * de cada movimentação desde 2026-08-21. É a única fonte: depois do `destroy`
 * do passo 1 a coluna de origem não existe mais em lugar nenhum.
 *
 * ## O que NÃO faz
 *
 * Não passa pelo `SetTicketKanbanColumnService`: aquilo é "o card mudou de
 * etapa", um acontecimento de negócio que notifica a empresa, dispara
 * automação de entrada, abre O.S. de agendamento e manda conversão para
 * Meta/Google. Restaurar é o contrário — é desfazer um efeito colateral.
 * Repetir os disparos mandaria ao cliente, a cada aceite, a mensagem de
 * quando ele agendou.
 *
 * Só age quando o card ficaria VAZIO. Card que já tem outra etapa não é
 * mexido, e card cuja etapa anterior saiu do funil também não.
 *
 * Nunca lança: é chamado dentro do aceitar, do devolver e do finalizar.
 */
/**
 * O que acontece com o card se a etiqueta de Suporte sair — SÓ LEITURA.
 *
 * - `temOutraEtapa`: o card tem outra coluna além do Suporte; sair dele não o
 *   deixa vazio e não há o que restaurar.
 * - `anterior`: a etapa em que ele estava antes de entrar no Suporte, quando
 *   a linha do tempo diz qual é e ela ainda existe no funil.
 *
 * Separado da escrita porque o ACEITE precisa da resposta ANTES de apagar a
 * etiqueta: sem etapa para onde voltar, ele deixa o card no Suporte (decisão
 * de 2026-09-30, ver `manterSeFicarSemEtapa`).
 *
 * Nunca lança: na dúvida, responde "sem etapa".
 */
const acharEtapaAnterior = async ({
  ticketId,
  companyId,
  tags,
  suporteTagId
}: {
  ticketId: number;
  companyId: number;
  tags: Tag[];
  suporteTagId: number;
}): Promise<{ temOutraEtapa: boolean; anterior: Tag | null }> => {
  try {
    const colunas = tags.filter(t => Number(t.kanban) === 1);
    const outras = colunas.filter(c => c.id !== suporteTagId).map(c => c.id);
    if (!outras.length) return { temOutraEtapa: false, anterior: null };

    // Sobrou alguma etapa? Então o card não fica vazio e nada aqui se aplica.
    const aindaTem = await TicketTag.findOne({
      where: { ticketId, tagId: outras }
    });
    if (aindaTem) return { temOutraEtapa: true, anterior: null };

    // A ENTRADA no Suporte é o evento que carrega de onde o card veio. Olha
    // alguns para trás porque entre ela e agora pode haver outras
    // movimentações — a mais recente pode ser uma saída, não a entrada.
    const eventos = await TicketEvent.findAll({
      where: { ticketId, companyId, type: "column_changed" },
      order: [["id", "DESC"]],
      limit: EVENTOS_PARA_TRAS
    });

    const entrada = eventos.find(
      e => Number(e.payload?.toTagId) === suporteTagId
    );
    const anteriorId = Number(entrada?.payload?.fromTagId);
    if (!anteriorId || anteriorId === suporteTagId) {
      return { temOutraEtapa: false, anterior: null };
    }

    // A etapa precisa continuar existindo como coluna DESTA empresa: coluna
    // apagada ou desmarcada como kanban não volta do passado.
    const anterior = colunas.find(c => c.id === anteriorId) || null;
    return { temOutraEtapa: false, anterior };
  } catch (err: any) {
    logger.warn(
      `[suporte] nao consegui ler a etapa anterior do ticket ${ticketId}: ${err?.message}`
    );
    return { temOutraEtapa: false, anterior: null };
  }
};

const restaurarEtapaAnterior = async ({
  ticketId,
  companyId,
  tags,
  suporteTagId,
  anterior
}: {
  ticketId: number;
  companyId: number;
  tags: Tag[];
  suporteTagId: number;
  anterior: Tag | null;
}): Promise<EtapaRestaurada | null> => {
  try {
    if (!anterior) return null;

    await TicketTag.create({ ticketId, tagId: anterior.id } as any);

    /*
     * O card volta para o funil da etapa restaurada, pela mesma razão que o
     * `SetTicketKanbanColumnService` faz isso ao mover: coluna de um funil com
     * `pipelineId` de outro não é desenhada em quadro nenhum.
     *
     * `silent` porque a lista de atendimentos ordena por `updatedAt`, e sair
     * do suporte não pode jogar a conversa para o topo da fila de todo mundo.
     */
    if (anterior.pipelineId) {
      await Ticket.update(
        { pipelineId: anterior.pipelineId },
        { where: { id: ticketId }, silent: true }
      );
    }

    RegistrarEventoDoTicketService({
      ticketId,
      companyId,
      type: "column_changed",
      userId: null,
      payload: {
        fromTagId: suporteTagId,
        fromTagName: tags.find(t => t.id === suporteTagId)?.name ?? null,
        toTagId: anterior.id,
        toTagName: anterior.name,
        // Marca a movimentação como automática: quem lê o histórico precisa
        // distinguir "alguém arrastou de volta" de "o sistema devolveu".
        restauradaDoSuporte: true
      }
    });

    logger.info(
      `[suporte] ticket ${ticketId} saiu do Suporte sem etapa e voltou para "${anterior.name}" (empresa ${companyId})`
    );

    return { id: anterior.id, name: anterior.name };
  } catch (err: any) {
    logger.warn(
      `[suporte] nao consegui devolver o ticket ${ticketId} a etapa anterior: ${err?.message}`
    );
    return null;
  }
};

/**
 * Tira o ticket da fila de **Suporte**, e só dela.
 *
 * ## O que essa etiqueta significa nas duas telas
 *
 * | Onde | O que ela decide |
 * |---|---|
 * | Atendimentos | a aba: `Aguardando` é `pending` SEM ela; `Suporte` é `pending` COM ela |
 * | Kanban | a coluna "Suporte" |
 *
 * ## Por que só ela, e não todas as colunas
 *
 * "Suporte" é fila de espera: alguém precisa pegar. "Agendado", "Serviço
 * finalizado" e "Fechado" são ETAPAS do funil — apagá-las ao devolver o
 * atendimento jogaria fora a informação de onde o lead estava, que é
 * justamente o que aquelas colunas guardam. Decisão do Fabio em 2026-08-18,
 * depois de uma primeira versão que limpava todas.
 *
 * E quando a etapa JÁ tinha sido apagada — porque entrar no Suporte é uma
 * troca de coluna, e trocar de coluna tira o card de todas —, o card ficava
 * sem nenhuma, na raia "Em aberto". `restaurarEtapaAnterior` (acima) devolve
 * a etapa lendo a linha do tempo. Decisão do Fabio em 2026-09-25: pode ficar
 * em Suporte, não pode cair em "Em aberto".
 *
 * ## Por que não passa pelo `SetTicketKanbanColumnService`
 *
 * Aquele serviço é o "trocar de coluna" — ele tira o card de todas as colunas
 * e o põe em uma. Aqui a operação é outra: sair de UMA etiqueta específica,
 * preservando qualquer outra. Forçar isso lá dentro faria o serviço de coluna
 * responder por duas regras diferentes e a próxima pessoa teria de descobrir
 * qual delas está em jogo.
 */
const RemoverEtiquetaDeSuporteService = async ({
  ticketId,
  companyId,
  manterSeFicarSemEtapa = false
}: {
  ticketId: number;
  companyId: number;
  /**
   * Sem etapa para onde voltar, o card FICA no Suporte em vez de cair em
   * "Em aberto". Usado pelo ACEITE (CRM e celular).
   *
   * Decisão do Fabio em 2026-09-30: quem assume não tira o card da etapa em
   * que ele está — o card mostra a foto de quem assumiu (ou "Assumido no
   * WA"), e é isso que diz que a fila já tem dono. Devolver e finalizar
   * continuam tirando.
   */
  manterSeFicarSemEtapa?: boolean;
}): Promise<{
  removida: boolean;
  restaurada: EtapaRestaurada | null;
  mantida?: boolean;
  /**
   * A etiqueta Suporte que o ticket TINHA ao entrar aqui (removida ou mantida).
   * Ausente = o ticket não estava no Suporte. É o que o aceite usa para rodar
   * as automações penduradas na etiqueta depois de ela sair.
   */
  estavaNoSuporte?: { tagId: number };
}> => {
  const tags = await Tag.findAll({ where: { companyId } });

  const suporte = tags.find(
    t => (t.name || "").trim().toLowerCase() === NOME_DA_ETIQUETA_DE_SUPORTE
  );

  // Empresa sem essa etiqueta não tem a aba Suporte: não há o que fazer.
  if (!suporte) return { removida: false, restaurada: null };

  // Lido ANTES de apagar: o aceite decide por aqui se o card sai do Suporte.
  const { temOutraEtapa, anterior } = await acharEtapaAnterior({
    ticketId,
    companyId,
    tags,
    suporteTagId: suporte.id
  });

  if (manterSeFicarSemEtapa && !temOutraEtapa && !anterior) {
    const tinha = await TicketTag.findOne({
      where: { ticketId, tagId: suporte.id },
      attributes: ["tagId"]
    });
    return {
      removida: false,
      restaurada: null,
      mantida: true,
      ...(tinha ? { estavaNoSuporte: { tagId: suporte.id } } : {})
    };
  }

  const removidas = await TicketTag.destroy({
    where: { ticketId, tagId: suporte.id }
  });

  if (!removidas) return { removida: false, restaurada: null };

  // ANTES do emit: a tela recebe o card já com a etapa de volta, em vez de
  // mostrar "Em aberto" e se corrigir depois.
  const restaurada = temOutraEtapa
    ? null
    : await restaurarEtapaAnterior({
        ticketId,
        companyId,
        tags,
        suporteTagId: suporte.id,
        anterior
      });

  // Só avisa a interface quando algo mudou de verdade — um emit por devolução
  // de ticket que nunca esteve em Suporte é trabalho para todo mundo que
  // estiver com a tela aberta.
  await EmitTicketUpdate(ticketId, companyId);

  return { removida: true, restaurada, estavaNoSuporte: { tagId: suporte.id } };
};

export default RemoverEtiquetaDeSuporteService;
