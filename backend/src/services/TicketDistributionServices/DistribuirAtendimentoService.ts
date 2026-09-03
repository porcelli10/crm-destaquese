import sequelize from "../../database";
import Ticket from "../../models/Ticket";
import TicketDistributionRule from "../../models/TicketDistributionRule";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import UpdateTicketService from "../TicketServices/UpdateTicketService";
import EmitTicketUpdate from "../TicketServices/EmitTicketUpdate";
import { escolherProximo } from "../../helpers/distribuicaoPorPeso";
import { logger } from "../../utils/logger";

/** Interruptor por empresa. Diferente de "enabled" = desligado. */
export const CHAVE_DISTRIBUICAO = "distribuicaoAutomatica";

/** Pausar o agente de IA ao distribuir. "enabled" = pausa. */
export const CHAVE_PAUSA_AGENTE = "distribuicaoPausaAgente";

/** Em que aba o atendimento distribuído nasce: "pending" ou "open". */
export const CHAVE_STATUS = "distribuicaoStatus";

export const STATUS_PADRAO = "pending";

export interface ResultadoDaDistribuicao {
  /** A empresa não ligou o interruptor. */
  desligado?: boolean;
  /** Ninguém ativo na régua — nada foi distribuído, e o log diz. */
  semAlvos?: boolean;
  atribuidoA?: number;
  status?: string;
  pausouAgente?: boolean;
}

/**
 * Dá dono ao atendimento que ACABOU de nascer, obedecendo ao percentual que o
 * admin configurou.
 *
 * ## O gancho é o `nasceuAgora`, e não "toda mensagem recebida"
 *
 * A bandeira vem do `FindOrCreateTicketService` e é a mesma que o
 * `MarcarLeadOrganicoService` usa ao lado, pela mesma razão: isto precisa
 * acontecer **uma vez**, na primeira mensagem. Rodando em toda mensagem, cada
 * uma das centenas de milhares que chegam pagaria a leitura dos interruptores
 * para descobrir que o ticket já tem dono.
 *
 * **Conversa REABERTA não é redistribuída.** O `FindOrCreateTicketService`
 * limpa o `userId` de um atendimento que volta de `closed`, mas ele não
 * "nasceu": quem escreve de novo depois de meses não é um lead novo para
 * efeito de rateio, e redistribuir tiraria a conversa de quem já a conhecia.
 * É a mesma régua do lead orgânico.
 *
 * ## Nunca lança
 *
 * Roda dentro do webhook de entrada, depois de a mensagem já estar gravada. Um
 * erro ao ESCOLHER um dono não pode derrubar o recebimento da mensagem do
 * cliente — o preço de falhar é um atendimento sem dono, que é exatamente o
 * comportamento de antes desta função existir.
 *
 * ## Os três ajustes, e por que todos nascem no lado conservador
 *
 * | chave | ausente | o que muda |
 * |---|---|---|
 * | `distribuicaoAutomatica` | **desligado** | liga o rateio |
 * | `distribuicaoPausaAgente` | **desligado** | se atribuir PAUSA o agente de IA |
 * | `distribuicaoStatus` | **pending** | em que aba o atendimento nasce |
 *
 * O do meio é o caro. Atribuir passa pelo `UpdateTicketService`, e ele despacha
 * `ticket.accepted` ou `ticket.assigned` — os dois mandam o agente de IA
 * **pausar** naquele contato. Em 14 das 16 empresas com agente, quem atende
 * primeiro é o robô: ligado por padrão, isto silenciaria a IA em **todo lead
 * novo** já no dia do deploy, sem ninguém ter pedido. Por isso o padrão é
 * atribuir sem pausar — o dono existe para quando a conversa chegar a um
 * humano — e pausar é uma escolha dita com todas as letras.
 */
const DistribuirAtendimentoService = async (
  ticketId: number,
  companyId: number,
  nasceuAgora: boolean
): Promise<ResultadoDaDistribuicao> => {
  try {
    if (!ticketId || !companyId || !nasceuAgora) return {};

    /*
     * A leitura do interruptor vem PRIMEIRO, e é a única consulta que uma
     * empresa desligada paga. Isto roda a cada atendimento que nasce — de 12 a
     * 66 vezes por dia por empresa, medido em 2026-09-03 — e hoje nenhuma tem
     * o rateio ligado.
     */
    const ligado = await ListSettingsServiceOne({
      companyId,
      key: CHAVE_DISTRIBUICAO
    });
    if (ligado?.value !== "enabled") return { desligado: true };

    const escolhido = await sortearComTrava(companyId);

    if (!escolhido) {
      /*
       * Régua vazia com o interruptor ligado é um estado que alguém precisa
       * ver. Sair calado aqui reproduziria o defeito da automação "Vincular
       * Responsável" da Ritech, montada sem usuário: o card entrava na coluna,
       * nada acontecia, e não havia rastro de por quê.
       */
      logger.warn(
        `[distribuicao] empresa ${companyId}: rateio ligado e nenhum atendente ` +
          `ativo na régua — ticket ${ticketId} ficou sem dono`
      );
      return { semAlvos: true };
    }

    const pausar =
      (
        await ListSettingsServiceOne({
          companyId,
          key: CHAVE_PAUSA_AGENTE
        })
      )?.value === "enabled";

    const statusAlvo = await statusConfigurado(companyId);

    /*
     * O contador de não lidas, lido do BANCO antes de atribuir.
     *
     * O `UpdateTicketService` começa por `SetTicketMessagesAsRead`, que o
     * **zera**. Isso é honesto no botão Aceitar, apertado por quem acabou de
     * ler a conversa; aqui não é — a mensagem do cliente chegou há
     * milissegundos e ninguém leu nada. Sem restaurar, o rateio apagaria o
     * badge de "cliente escreveu e ninguém respondeu" em TODO lead novo, que é
     * justamente o sinal pelo qual a fila é trabalhada. É a mesma correção que
     * o `DespausarAgenteInativoService` já documenta.
     */
    const antes = await Ticket.findByPk(ticketId, {
      attributes: ["id", "unreadMessages"]
    });
    const naoLidas = Number(antes?.unreadMessages || 0);

    const resultado = await UpdateTicketService({
      ticketData: { status: statusAlvo, userId: escolhido },
      ticketId,
      companyId,
      /*
       * "system" é o que impede a linha do tempo de CREDITAR quem não fez
       * nada. Sem isto ela escreveria "Fulano aceitou o atendimento" — e o
       * Fulano não clicou em coisa nenhuma, foi escalado. Com `via: system` a
       * conversa escreve "Atendimento atribuído automaticamente a Fulano", a
       * mesma frase que a automação do Kanban já usa.
       */
      actionOrigin: "system",
      naoPausarAgente: !pausar
    });

    /*
     * O `UpdateTicketService` ENGOLE o próprio erro: loga e devolve
     * `undefined`. Sem conferir o retorno, um atendimento que não mudou seria
     * contado como distribuído — foi assim que um script de reclassificação
     * relatou "3 movidos, 0 falhas" com os três parados no status antigo.
     */
    if (resultado?.ticket?.userId !== escolhido) {
      logger.warn(
        `[distribuicao] ticket ${ticketId} não recebeu o dono ${escolhido} ` +
          `(empresa ${companyId})`
      );
      return {};
    }

    await restaurarNaoLidas(ticketId, companyId, naoLidas);

    logger.info(
      `[distribuicao] ticket ${ticketId} atribuído ao usuário ${escolhido} ` +
        `(empresa ${companyId}, status ${statusAlvo}, ` +
        `${pausar ? "pausando" : "sem pausar"} o agente)`
    );

    return {
      atribuidoA: escolhido,
      status: statusAlvo,
      pausouAgente: pausar
    };
  } catch (erro: any) {
    logger.error(
      `[distribuicao] falhou no ticket ${ticketId} (empresa ${companyId}): ${erro?.message}`
    );
    return {};
  }
};

/**
 * Escolhe o próximo e já marca a vez dele, sob trava.
 *
 * ## A trava é do BANCO, e serializa por empresa
 *
 * Duas mensagens chegando no mesmo instante leriam os mesmos contadores e
 * escolheriam a mesma pessoa — e nesse volume isso não é hipótese: campanha e
 * disparo entregam leads em rajada. `FOR UPDATE` sobre as linhas da empresa
 * serializa os sorteios daquela empresa **e só dela**. Ler-escolher-gravar sem
 * trava é o defeito que o `MoveStockService` e o cupom da roleta já
 * documentam.
 *
 * `ORDER BY id` no lock não é enfeite: sem uma ordem fixa, duas transações que
 * peguem as mesmas linhas em ordens diferentes travam uma na outra.
 *
 * ## O contador sobe ANTES de o atendimento ser atribuído
 *
 * A ordem inversa é tentadora (só contar o que deu certo) e é o lado errado do
 * erro. Falhando o `UpdateTicketService`, contar a mais faz uma pessoa pular a
 * vez — um lead de diferença, que a régua corrige sozinha na rodada seguinte.
 * Contar depois e falhar no meio faria a MESMA pessoa ser escolhida de novo, e
 * de novo, concentrando a fila justamente em quem não conseguiu receber.
 */
const sortearComTrava = async (companyId: number): Promise<number | null> =>
  sequelize.transaction(async transaction => {
    const alvos = await TicketDistributionRule.findAll({
      where: { companyId, active: true },
      attributes: ["id", "userId", "weight", "assignedCount"],
      order: [["id", "ASC"]],
      lock: transaction.LOCK.UPDATE,
      transaction
    });

    if (!alvos.length) return null;

    const escolhido = escolherProximo(
      alvos.map(a => ({
        userId: a.userId,
        weight: a.weight,
        assignedCount: a.assignedCount
      }))
    );

    if (!escolhido) return null;

    const linha = alvos.find(a => a.userId === escolhido);
    if (!linha) return null;

    await linha.update(
      {
        assignedCount: Number(linha.assignedCount || 0) + 1,
        lastAssignedAt: new Date()
      },
      { transaction }
    );

    return escolhido;
  });

/**
 * Devolve ao atendimento o contador de não lidas que ele tinha.
 *
 * **`silent`** para não carimbar o `updatedAt` de novo: quem mexeu no
 * atendimento foi o `UpdateTicketService`, e o instante que vale é o dele — a
 * lista de atendimentos ordena por essa coluna.
 *
 * Best-effort: falhar aqui não desfaz a atribuição, que é o que importa.
 */
const restaurarNaoLidas = async (
  ticketId: number,
  companyId: number,
  naoLidas: number
): Promise<void> => {
  if (naoLidas <= 0) return;

  try {
    await Ticket.update(
      { unreadMessages: naoLidas },
      { where: { id: ticketId, companyId }, silent: true }
    );

    // O `UpdateTicketService` já emitiu, e emitiu com o contador zerado: sem
    // este segundo aviso a lista mostraria 0 até o F5.
    await EmitTicketUpdate(ticketId, companyId);
  } catch (erro: any) {
    logger.warn(
      `[distribuicao] não restaurei o contador do ticket ${ticketId}: ${erro?.message}`
    );
  }
};

/**
 * Em que aba o atendimento distribuído nasce.
 *
 * `pending` (padrão) deixa o card na **FixIA** com o nome de quem vai pegar —
 * ele continua na fila de todo mundo, e ninguém precisa olhar a aba de outra
 * pessoa para saber que existe. `open` manda direto para a **Equipe** do
 * atendente, o que é distribuição no sentido forte e tem o preço de a aba
 * Equipe mostrar a cada um só o que é dele: um lead que a pessoa não olhar
 * fica invisível para o resto.
 *
 * Valor gravado que não seja um dos dois cai no padrão e sai um WARN — é a
 * mesma classe de lista fechada dos status dos Relatórios, e aqui cair no
 * padrão é seguro porque o padrão é o lado conservador.
 */
const statusConfigurado = async (companyId: number): Promise<string> => {
  const guardado = await ListSettingsServiceOne({
    companyId,
    key: CHAVE_STATUS
  });

  const valor = (guardado?.value ?? "").trim();
  if (!valor) return STATUS_PADRAO;

  if (valor !== "pending" && valor !== "open") {
    logger.warn(
      `[distribuicao] empresa ${companyId} com status inválido ("${valor}"): ` +
        `usando "${STATUS_PADRAO}"`
    );
    return STATUS_PADRAO;
  }

  return valor;
};

export default DistribuirAtendimentoService;
