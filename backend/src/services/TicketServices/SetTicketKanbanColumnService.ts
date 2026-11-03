import { Op } from "sequelize";
import Tag from "../../models/Tag";
import Ticket from "../../models/Ticket";
import TicketTag from "../../models/TicketTag";
import EmitTicketUpdate from "./EmitTicketUpdate";
import SendTicketConversionService from "../MetaAdsServices/SendTicketConversionService";
import SincronizarCaixaDoCardService from "../FinancialServices/SincronizarCaixaDoCardService";
import SendTicketLeadConversionService from "../MetaAdsServices/SendTicketLeadConversionService";
import SendTicketGoogleConversionService from "../GoogleAdsServices/SendTicketGoogleConversionService";
import RegistrarEventoDoTicketService from "../TicketEventServices/RegistrarEventoDoTicketService";
import NotificarSuporteService from "./NotificarSuporteService";
import UpdateTicketService from "./UpdateTicketService";
import { retomarAgenteAoSairDaColuna } from "./AgenteTravadoPelaColunaService";
import RegistrarComissaoDaVendaService from "./RegistrarComissaoDaVendaService";
import CriarOsAoAgendarService from "../ServiceOrderServices/CriarOsAoAgendarService";
import { ehColunaDeAgendamento } from "../../helpers/agendamentoDoCard";
import { NOME_DA_ETIQUETA_DE_SUPORTE } from "../../helpers/etiquetaDeSuporte";
import { logger } from "../../utils/logger";
import emFilaPorChave from "../../helpers/filaPorChave";

interface Request {
  ticketId: number;
  /** tag/coluna de destino (já validada como pertencente à empresa) */
  tagId: number;
  companyId: number;
  /**
   * Quem arrastou o card. Ausente é o caso normal e legítimo: a API externa e
   * o fechamento automático por valor movem sem pessoa por trás, e a linha do
   * tempo escreve "o sistema" em vez de chutar um nome.
   */
  actionUserId?: number | null;
  /**
   * Por onde a troca veio quando não há pessoa: "automation" (ação de uma
   * automação do Kanban) ou "api" (API externa — agente de IA, site, n8n).
   * Vai no payload da linha do tempo, e é o que o histórico do card usa para
   * separar "automação" de "atendente". Ausente = sistema.
   */
  via?: "automation" | "api" | null;
}

/**
 * Coloca o card (ticket) em UMA coluna do Kanban: remove as demais tags de
 * coluna, adiciona a de destino e avisa a interface em tempo real.
 *
 * É a implementação ÚNICA do "trocar de coluna" — a API externa
 * (MoveKanbanCardService) e o fechamento automático por valor passam por aqui.
 * Duas implementações divergiriam justamente no que é silencioso: o card
 * ficando em duas colunas ao mesmo tempo.
 *
 * NÃO dispara automações: quem chama decide, porque a regra é diferente em
 * cada caso (a API externa dispara sempre; o fechamento por valor só quando o
 * card realmente muda de coluna, para não repetir mensagem ao cliente).
 * `moved` diz se a coluna mudou de fato.
 */
const SetTicketKanbanColumnService = async ({
  ticketId,
  tagId,
  companyId,
  actionUserId = null,
  via = null
}: Request): Promise<{ moved: boolean }> => {
  const columns = await Tag.findAll({ where: { companyId, kanban: 1 } });
  const otherColumnIds = columns.map(c => c.id).filter(id => id !== tagId);

  // De ONDE o card veio, lido ANTES do destroy abaixo. Depois dele a origem
  // não existe mais em lugar nenhum, e a linha do tempo diria só para onde
  // foi — que é a metade menos útil de "movido de X para Y".
  /*
   * A troca do vínculo é UMA de cada vez por card.
   *
   * São três passos (tirar das outras colunas, conferir, pôr na nova) e duas
   * trocas simultâneas se entrelaçavam: o agente de IA movendo pela API no
   * instante em que o atendente arrasta. Cada uma apagava as colunas que via
   * e criava a sua — e o card terminava em DUAS colunas, somando o valor nas
   * duas. Só este trecho entra na fila: o resto do serviço chama outros que
   * podem voltar aqui, e uma fila em volta de tudo esperaria por si mesma.
   */
  const { anterior, already } = await emFilaPorChave(
    `coluna-do-card:${ticketId}`,
    async () => {
      const veioDe = otherColumnIds.length
        ? await TicketTag.findOne({
            where: { ticketId, tagId: { [Op.in]: otherColumnIds } }
          })
        : null;

      if (otherColumnIds.length) {
        await TicketTag.destroy({
          where: { ticketId, tagId: { [Op.in]: otherColumnIds } }
        });
      }

      const jaEstava = await TicketTag.findOne({ where: { ticketId, tagId } });
      if (!jaEstava) {
        await TicketTag.create({ ticketId, tagId } as any);
      }
      return { anterior: veioDe, already: jaEstava };
    }
  );

  /*
   * O card assume o FUNIL da coluna de destino.
   *
   * Mover para uma coluna de outro funil é mover o lead de funil — legítimo, e
   * é como o card sai de Vendas e entra em Assistência. Sem isto ele ficaria
   * carregando uma coluna que o quadro dele não desenha: sumiria do quadro
   * antigo (a coluna não é de lá) e do novo (o `pipelineId` não é de lá), sem
   * ninguém ter apagado nada.
   *
   * `silent` porque a lista de atendimentos ordena por `updatedAt`: arrastar
   * um card não pode fazer a conversa pular para o topo da fila de todo mundo.
   * É a mesma razão já anotada na adoção de ticket órfão do histórico.
   */
  const colunaDestino = columns.find(c => c.id === tagId);
  if (colunaDestino?.pipelineId) {
    await Ticket.update(
      { pipelineId: colunaDestino.pipelineId },
      { where: { id: ticketId }, silent: true }
    );
  }

  /*
   * Só registra quando o card MUDOU de coluna — `already` é regravar a mesma.
   * Sem isso, arrastar e soltar no mesmo lugar encheria a conversa de "movido
   * de Suporte para Suporte".
   */
  if (!already) {
    const nomeDaColuna = (id: number | null | undefined) =>
      columns.find(c => c.id === id)?.name ?? null;

    RegistrarEventoDoTicketService({
      ticketId,
      companyId,
      type: "column_changed",
      userId: actionUserId,
      payload: {
        fromTagId: anterior?.tagId ?? null,
        fromTagName: nomeDaColuna(anterior?.tagId),
        toTagId: tagId,
        toTagName: nomeDaColuna(tagId),
        ...(via && !actionUserId ? { via } : {})
      }
    });

    /*
     * Entrou no SUPORTE: avisa a empresa inteira.
     *
     * Pendura no MESMO `if` da linha do tempo, e isso não é economia de
     * código: a pergunta "o card mudou de coluna de fato?" precisa ter uma
     * resposta só. Com uma régua própria, um dia a conversa registraria a
     * entrada e ninguém seria avisado — ou o contrário. É a mesma decisão que
     * pendurou os eventos do agente de IA nos `if` do `UpdateTicketService`.
     *
     * Aqui está o único lugar que precisa disso: `SetTicketKanbanColumnService`
     * é a implementação ÚNICA de trocar de coluna, e por ela passam o arrastar
     * do card, a API externa (que é como o agente de IA manda para o suporte) e
     * o fechamento por valor.
     *
     * A comparação é pelo NOME, minúsculo e sem espaços nas pontas — a mesma
     * régua do `RemoverEtiquetaDeSuporteService` e da aba Suporte. Divergir
     * aqui faria o card entrar na coluna sem ninguém ser avisado.
     */
    if (
      String(nomeDaColuna(tagId) || "")
        .trim()
        .toLowerCase() === NOME_DA_ETIQUETA_DE_SUPORTE
    ) {
      NotificarSuporteService({ ticketId, companyId, actionUserId });

      /*
       * Entrar na coluna Suporte DEVOLVE o atendimento para a fila.
       *
       * Sem isto, arrastar um atendimento já aceito para Suporte só pintava a
       * coluna: o ticket continuava `open` e portanto na aba **Equipe**, nunca
       * na aba **Suporte** — que é `pending` COM a etiqueta. E não havia volta
       * possível, porque o botão Retornar faz `pending` e **tira** a etiqueta
       * (cai em FixIA). Os dois caminhos erravam o alvo por metades opostas.
       *
       * Passa pelo `UpdateTicketService`, nunca por um `ticket.update` cru: é
       * ele que emite o `delete` da sala do status antigo e o `update` da nova
       * — o que move o card de aba na tela de todo mundo — e que carimba a
       * linha do tempo.
       *
       * `paraFilaDeSuporte` desliga lá as duas coisas que o Retornar faz e que
       * aqui seriam o contrário do pedido: remover a etiqueta e acordar o
       * agente de IA.
       *
       * **Só de `open`.** Um ticket que já está `pending` é o caso normal (a
       * IA mandando para o suporte) e não há o que devolver; um `closed` não
       * pode ser ressuscitado por um arrastar de card — quem quer retomar
       * reabre na tela.
       *
       * `userId: null` porque a fila de Suporte é, por definição, o que
       * ninguém pegou — é o que o `NotificarSuporteService` já assume ao
       * avisar a empresa inteira em vez de uma pessoa.
       *
       * Best-effort: falhar aqui não pode desfazer a troca de coluna, que já
       * aconteceu. O card fica na coluna certa e o status se conserta com um
       * Retornar.
       */
      const paraFila = await Ticket.findOne({
        where: { id: ticketId, companyId },
        attributes: ["id", "status"]
      });

      if (paraFila?.status === "open") {
        try {
          await UpdateTicketService({
            ticketData: { status: "pending", userId: null },
            ticketId,
            companyId,
            // Aqui é `number | null`; lá é `string | null`. Sem converter, o
            // `tsc` reclama — e o build do backend engole erro de tipo
            // (`yarn build || true`), então isto passaria batido até o card
            // não voltar para a fila em produção.
            actionUserId: actionUserId != null ? String(actionUserId) : null,
            paraFilaDeSuporte: true
          });
        } catch (err: any) {
          logger.warn(
            `[suporte] card ${ticketId} entrou na coluna mas nao voltou para a fila: ${err?.message}`
          );
        }
      }
    }

    /*
     * SAIU de uma coluna que segurava o agente: solta o robô.
     *
     * A trava (`Tags.manterAgentePausado`) impede as três portas de retomada
     * — devolver para a fila, finalizar e a ação "Retomar o agente de IA".
     * Sem uma porta de SAÍDA, um card esquecido numa coluna dessas ficaria com
     * a IA muda para sempre, e ninguém ligaria uma coisa à outra.
     *
     * Vai DEPOIS de o vínculo novo estar gravado, e a ordem é o ponto: o
     * `agent.resume` passa pela mesma guarda no `DispatchAutomationWebhook`,
     * que consulta a coluna ATUAL do card. Disparado antes, ele veria a coluna
     * travada e engoliria a própria retomada.
     *
     * Sem `await`: falar com o agente não pode segurar o arrastar do card, e o
     * serviço por baixo nunca lança. Mesmo tratamento do
     * `NotificarSuporteService` logo acima.
     */
    retomarAgenteAoSairDaColuna({
      ticketId,
      companyId,
      colunaAnterior: columns.find(c => c.id === anterior?.tagId) ?? null,
      colunaDestino: colunaDestino ?? null
    });
  }

  // Entrou na coluna "Agendado": se a empresa ligou "criar a O.S. ao
  // agendar", ela nasce aqui — pelo mesmo serviço da ação de coluna, que
  // desiste se já houver uma em andamento. Só quando o card MUDOU de coluna.
  if (!already && ehColunaDeAgendamento(colunaDestino?.name)) {
    await CriarOsAoAgendarService({ ticketId, companyId, origem: "coluna" });
  }

  // A comissão da venda: entrou na coluna de fechamento com valor, congela o
  // % e o beneficiário; saiu dela, limpa. ANTES do emit, para o card já ir
  // com a comissão para a tela. O serviço nunca lança.
  await RegistrarComissaoDaVendaService({ ticketId, companyId, actionUserId });

  // A venda no Caixa: paga na coluna de fechamento, pendente fora dela
  // (2026-11-03). Nunca lança.
  await SincronizarCaixaDoCardService({ ticketId, companyId, mudouDeColuna: !already });

  // Atualiza Kanban e lista de atendimentos em tempo real.
  await EmitTicketUpdate(ticketId, companyId);

  // Devolve a venda à Meta se esta for a coluna de fechamento (o serviço
  // revalida tudo e deduplica; aqui não se decide nada). Best-effort e sem
  // await: falar com a Meta não pode segurar o arrastar do card.
  SendTicketConversionService({ ticketId, companyId });
  // Coluna de agendamento → evento de AGENDAMENTO pra Meta (10/10/2026).
  SendTicketLeadConversionService({ ticketId, companyId });
  // Meta e Google são independentes: a operação move UM card, e
  // cada plataforma decide sozinha se aquilo virou conversão para ela. Um
  // serviço tentando falar com as duas teria de decidir o que fazer quando uma
  // aceita e a outra recusa — e a resposta é "nada".
  SendTicketGoogleConversionService({ ticketId, companyId });

  return { moved: !already };
};

export default SetTicketKanbanColumnService;
