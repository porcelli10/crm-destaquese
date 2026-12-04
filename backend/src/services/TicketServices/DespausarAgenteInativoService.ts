import { Op, fn, col, literal } from "sequelize";
import Ticket from "../../models/Ticket";
import Message from "../../models/Message";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import UpdateTicketService from "./UpdateTicketService";
import EmitTicketUpdate from "./EmitTicketUpdate";
import { ticketsComAgenteTravado } from "./AgenteTravadoPelaColunaService";
import { logger } from "../../utils/logger";
import { NOME_DA_ETIQUETA_DE_SUPORTE } from "../../helpers/etiquetaDeSuporte";

/** Interruptor por empresa. Diferente de "enabled" = desligado. */
export const CHAVE_DESPAUSAR = "despausarAgenteInativo";

/** Quantas horas sem interação até devolver. Vazio = `HORAS_PADRAO`. */
export const CHAVE_HORAS = "despausarAgenteHoras";

/**
 * "enabled" = atendimento que tem VENDEDOR atribuído (`userId` preenchido)
 * não é devolvido, e o agente continua pausado nele. Ausente = desligado, que
 * é o comportamento de antes desta chave existir: todo `open` parado volta.
 *
 * Existe porque os dois casos de "atendimento aberto" não são o mesmo caso:
 * a maioria dos `open` desta operação **não tem dono** — foram aceitos pelo
 * eco da Coexistência, que não traz identidade — e ali o robô calado para
 * sempre é só defeito. Mas o `open` com nome é alguém que assumiu de
 * propósito; numa loja que quer o vendedor dono do lead até o fim, devolver
 * esse por inatividade tira a conversa de quem a conhece e põe o robô no
 * lugar. Quem decide qual dos dois vale é a empresa.
 */
export const CHAVE_PRESERVA_ATENDENTE = "despausarAgentePreservaAtendente";

/**
 * Prazo em MINUTOS (2026-11-18, pedido da Mac Fix: "se o humano ficar 10 min
 * sem responder, a IA atende"). Quando existe e é válido, vence o
 * `despausarAgenteHoras`. Piso de 5 min.
 */
export const CHAVE_MINUTOS = "despausarAgenteMinutos";
export const MINUTOS_MINIMO = 5;
export const MINUTOS_MAXIMO = 10080;

/**
 * "enabled" = só devolve quando o CLIENTE falou por último
 * (`lastMessageFromMe = false`): é o cliente esperando a resposta de uma
 * pessoa. Sem isto, com prazo de minutos, o atendimento sairia das mãos do
 * vendedor sempre que o CLIENTE demorasse a responder.
 */
export const CHAVE_SO_CLIENTE_ESPERANDO = "despausarAgenteSoClienteEsperando";

/**
 * "enabled" = na devolução por inatividade, quando o CLIENTE falou por último,
 * a IA responde o que ficou pendente — ou transfere para o Suporte com o script
 * da empresa, se não souber (2026-12-04, Fabio: "quem quiser ativa, quem não
 * quiser desativa"). Vai no `ticket.returned` como `iaRespondeNaDevolucao`.
 *
 * Ausente/desligado = regra de 30/11: o agente só solta a pausa e espera o
 * cliente chamar de novo. O buraco que isto fecha: o cliente fala por último,
 * a equipe não responde, o atendimento volta para a fila da FixIA e ninguém —
 * nem gente, nem IA — responde. Medido 27/11–04/12: 1.646 devoluções assim, com
 * fala que pedia resposta, em 38 empresas.
 *
 * Quem confere "o cliente falou por último", o "ok/obrigado" que não pede
 * resposta e a idade da mensagem (até 24 h) é o agente, com o histórico dele.
 */
export const CHAVE_IA_RESPONDE = "despausarAgenteIaResponde";

export const HORAS_PADRAO = 3;

/** Motivo da devolução por este job: linha do tempo e `ticket.returned.motivoDevolucao`. */
export const MOTIVO_DEVOLUCAO_INATIVIDADE = "inatividade";

/*
 * Atendimento com a etiqueta "IA Desligada" NUNCA é devolvido (2026-11-27,
 * pedido do Fabio). É a etiqueta que desliga o agente num contato
 * (`EtiquetaQuePausaAgenteService.NOME_ETIQUETA_DE_PAUSA`). Ela já tem
 * `manterAgentePausado = true` e era pulada pela conferência de
 * `ticketsComAgenteTravado` — mas só DEPOIS de ler os candidatos, então uma
 * fila em que os 200 mais parados fossem todos "IA Desligada" travaria o job.
 * No `where` o problema não existe.
 *
 * NÃO é a "IA Pausada": essa o próprio agente põe a cada pausa (aceite etc.),
 * e excluí-la tiraria do job 22.003 dos 32.919 `open` (medido no dia).
 *
 * Nome em minúsculas, sem espaço nas pontas. Valor constante, sem `:`, então
 * entra no SQL cru sem replacement.
 */
export const NOME_ETIQUETA_IA_DESLIGADA = "ia desligada";

/*
 * Atendimento com a etiqueta (ou coluna) "Suporte" também não é devolvido
 * (2026-11-27, pedido do Fabio). Desde 17/10 aceitar não tira do Suporte, e
 * havia 3.094 atendimentos `open` com a etiqueta: devolvê-los tirava a
 * etiqueta (regra do Retornar), jogava na FixIA e acordava o agente — ~10 mil
 * devoluções assim em 30 dias. Quem está no Suporte fica com quem atende até
 * alguém finalizar ou devolver à mão. Mesma régua de nome da aba Suporte.
 */
export const ETIQUETAS_QUE_SEGURAM_A_DEVOLUCAO = [
  NOME_ETIQUETA_IA_DESLIGADA,
  NOME_DA_ETIQUETA_DE_SUPORTE
];

const semEtiquetaSql = (nomes: string[]): string => `NOT EXISTS (
  SELECT 1 FROM "TicketTags" tt
  JOIN "Tags" tg ON tg."id" = tt."tagId"
  WHERE tt."ticketId" = "Ticket"."id"
    AND lower(trim(tg."name")) IN (${nomes.map(n => `'${n}'`).join(", ")})
)`;

export const SEM_ETIQUETA_QUE_SEGURA_SQL = semEtiquetaSql(
  ETIQUETAS_QUE_SEGURAM_A_DEVOLUCAO
);

/*
 * Com "A IA responde o cliente que ficou esperando" ligado na empresa
 * (`CHAVE_IA_RESPONDE`, 2026-12-04), o atendimento com a etiqueta Suporte
 * volta a ser devolvido — mas SÓ quando o cliente falou por último. É o card
 * que saiu da aba Suporte porque alguém respondeu (aceitou, foi para Equipe),
 * o cliente respondeu de volta e ninguém continuou: não está na aba Suporte,
 * não dispara o aviso de 15 min e não voltava para a fila. Medido em 04/12:
 * 482 assim em 3 dias, em 52 empresas.
 *
 * Devolvido, a etiqueta sai (regra do Retornar) e o agente responde; se não
 * souber, transfere de novo — o card volta para a aba Suporte, onde o aviso
 * alcança. Se foi a EQUIPE que falou por último, o card fica com ela, como
 * pediu a regra de 27/11. "IA Desligada" continua segurando sempre.
 */
export const SEM_ETIQUETA_QUE_SEGURA_COM_IA_RESPONDE_SQL = `(${semEtiquetaSql([
  NOME_ETIQUETA_IA_DESLIGADA
])} AND (${semEtiquetaSql([
  NOME_DA_ETIQUETA_DE_SUPORTE
])} OR "Ticket"."lastMessageFromMe" = false))`;

/*
 * Só contato que a IA JÁ ATENDEU (2026-11-30, Fabio). Família, fornecedor,
 * funcionário e cliente antigo da loja nunca falaram com o agente: devolvê-los
 * punha a IA respondendo o pai do dono e o fornecedor (iC Store, Rei do
 * Celular, 27/11). Medido 27–30/11: 2.300 das 9.717 devoluções eram de
 * contatos sem nenhuma fala da IA. `origin = 'ai'` em qualquer atendimento do
 * contato. No `where`, pelo mesmo motivo da etiqueta que segura.
 */
export const IA_JA_ATENDEU_SQL = `EXISTS (
  SELECT 1 FROM "Tickets" t2
  JOIN "Messages" m ON m."ticketId" = t2."id"
  WHERE t2."contactId" = "Ticket"."contactId"
    AND t2."companyId" = "Ticket"."companyId"
    AND m."origin" = 'ai'
)`;

/*
 * Só conversa RECENTE (2026-11-30, Fabio): precisa de mensagem nos últimos
 * `DIAS_CONVERSA_RECENTE` dias. Ligar a opção numa empresa devolvia de uma vez
 * as conversas paradas há meses — 8.305 devoluções em 27/11, ~7 mil delas com
 * mais de 7 dias. Conversa mais velha que isso fica com a equipe (e o
 * fechamento automático por inatividade cuida dela).
 */
export const DIAS_CONVERSA_RECENTE = 3;

/** SQL da conversa recente. `desde` é uma data gerada aqui (ISO), nunca entrada de usuário. */
export const conversaRecenteSql = (desde: Date): string => `EXISTS (
  SELECT 1 FROM "Messages" mr
  WHERE mr."ticketId" = "Ticket"."id"
    AND mr."importedHistory" = false
    AND mr."createdAt" >= '${desde.toISOString()}'
)`;

/*
 * Piso e teto do prazo. Menos de 1h devolveria conversa em curso — o atendente
 * que sai para almoçar perderia o atendimento e o robô responderia por cima
 * dele. Mais de uma semana não é "esfriou", é abandono, e para isso existe o
 * fechamento automático por inatividade.
 */
export const HORAS_MINIMO = 1;
export const HORAS_MAXIMO = 168;

/*
 * Quantos atendimentos uma rodada devolve, por empresa.
 *
 * Não é zelo: medido em 2026-08-28, **2.708 dos 2.956 atendimentos em `open`
 * já estavam parados há mais de 3h** — 409 só na Referência Cell. Sem teto, a
 * primeira rodada depois de ligar o interruptor dispararia 409 webhooks contra
 * o agente daquela empresa de uma vez, e 2.708 se todas ligassem juntas. Com
 * 50 a cada 10 minutos a maior fila drena em ~1h20, e o passivo é um evento
 * único: no dia seguinte a rodada devolve um punhado.
 */
export const MAX_POR_RODADA = 50;

/*
 * Quantos candidatos ler do banco antes de aplicar o teto.
 *
 * Precisa ser MAIOR que `MAX_POR_RODADA`, e é isso que impede o job de travar:
 * os candidatos vêm ordenados pelo mais parado, e o passo seguinte descarta
 * quem teve mensagem recente. Lendo exatamente 50, uma fila cujos 50 mais
 * antigos fossem todos descartados não devolveria nada — nem nessa rodada nem
 * em nenhuma das seguintes, porque os mesmos 50 viriam sempre na frente.
 * Lendo 4x, sobra de onde tirar.
 */
const CANDIDATOS_POR_RODADA = MAX_POR_RODADA * 4;

export interface ResumoDaDespausa {
  /** Empresa não ligou o interruptor, ou o prazo gravado é inválido. */
  desligado?: boolean;
  candidatos: number;
  /** Descartados por terem mensagem depois do corte. */
  comInteracaoRecente: number;
  /** Descartados por estarem em coluna que mantém o agente pausado. */
  travadosPelaColuna: number;
  devolvidos: number;
  falhas: number;
  /** Ficaram para a rodada seguinte por causa do teto. */
  adiados: number;
}

/**
 * Devolve para a fila o atendimento que esfriou, e com isso **despausa o
 * agente de IA** naquele contato.
 *
 * ## O buraco que ele fecha
 *
 * Aceitar um atendimento pausa o agente (`ticket.accepted`) e devolvê-lo o
 * retoma (`ticket.returned`) — mas devolver era só o botão **Retornar**, que
 * ninguém aperta. Consequência: o atendente fala com o cliente, a conversa
 * morre, e o contato fica com o robô **pausado para sempre**. Quando o lead
 * volta a escrever dias depois, não há atendente olhando (o card está em
 * Equipe, no nome de alguém) nem agente respondendo.
 *
 * Medido na produção em 2026-08-28: **2.956 atendimentos em `open`, e 2.708
 * parados há mais de 3h** — 2.300 deles há mais de 24h. Não é caso raro: é o
 * estado normal da operação.
 *
 * ## Passa pelo `UpdateTicketService`, nunca por um `update` próprio
 *
 * É ele que dispara o `ticket.returned` — o evento que RETOMA o agente, que é
 * a razão de tudo isto existir — e que tira o card da coluna **Suporte**, faz
 * o atendimento cair na aba **FixIA** e emite os sockets que movem o card na
 * tela de quem estiver com ela aberta. Um `ticket.update({status:"pending"})`
 * cru mudaria o status no banco e deixaria o agente pausado, ou seja, não
 * faria nada do que foi pedido.
 *
 * ## A régua é a última INTERAÇÃO, e não só o `updatedAt`
 *
 * O candidato é escolhido por `Tickets.updatedAt` (barato, indexado) e depois
 * **conferido contra a última mensagem** do atendimento. Os dois são
 * necessários, e isso foi medido:
 *
 * - `updatedAt` sozinho **mente para o lado perigoso**: 118 dos 2.956 abertos
 *   têm mensagem gravada DEPOIS dele. São conversas vivas que o job devolveria
 *   — e devolver conversa viva põe o robô respondendo por cima do atendente,
 *   o pior defeito que esta função pode ter.
 * - A última mensagem sozinha mentiria para o outro lado: quem acabasse de
 *   aceitar um atendimento parado há dias seria despachado no minuto seguinte,
 *   sem chance de trabalhar.
 *
 * Exigindo os dois, o instante que vale é o mais RECENTE dos dois — sempre o
 * lado conservador.
 *
 * ## Nada é dito ao cliente
 *
 * Nenhuma mensagem sai daqui. Devolver é reclassificação interna; um aviso
 * seria o CRM anunciando ao cliente que o atendimento dele esfriou.
 */
const DespausarAgenteInativoService = async (
  companyId: number
): Promise<ResumoDaDespausa> => {
  const vazio: ResumoDaDespausa = {
    candidatos: 0,
    comInteracaoRecente: 0,
    travadosPelaColuna: 0,
    devolvidos: 0,
    falhas: 0,
    adiados: 0
  };

  /*
   * A leitura do interruptor vem PRIMEIRO, e é a única consulta que uma
   * empresa desligada paga. O job roda para todas de dez em dez minutos, e
   * hoje nenhuma tem isto ligado — o atalho é o que o mantém barato.
   */
  const ligado = await ListSettingsServiceOne({
    companyId,
    key: CHAVE_DESPAUSAR
  });

  if (ligado?.value !== "enabled") return { ...vazio, desligado: true };

  const minutos = await minutosConfigurados(companyId);
  if (!minutos) return { ...vazio, desligado: true };

  const preservaAtendente = await preservarAtendente(companyId);
  const soClienteEsperando = await chaveLigada(
    companyId,
    CHAVE_SO_CLIENTE_ESPERANDO
  );
  const iaResponde = await chaveLigada(companyId, CHAVE_IA_RESPONDE);

  const corte = new Date(Date.now() - minutos * 60 * 1000);

  /*
   * `open` apenas. `pending` já está com o agente retomado (foi um
   * `ticket.returned` ou um `ticket.closed` que o pôs lá) e `closed` também —
   * devolver qualquer um dos dois seria disparar mais um evento para o agente
   * sem nada ter mudado.
   */
  const candidatos = await Ticket.findAll({
    where: {
      companyId,
      status: "open",
      isGroup: false,
      updatedAt: { [Op.lt]: corte },
      /*
       * Com a preservação ligada, o atendimento com dono nem vira candidato.
       * Filtrar aqui, e não em memória, é o que impede o caso ruim: se os
       * 200 candidatos mais parados fossem todos de vendedor, uma peneira
       * depois da leitura devolveria zero nesta rodada e em todas as
       * seguintes, porque os mesmos 200 viriam sempre na frente — a mesma
       * armadilha que `CANDIDATOS_POR_RODADA` existe para evitar.
       */
      ...(preservaAtendente ? { userId: null } : {}),
      ...(soClienteEsperando ? { lastMessageFromMe: false } : {}),
      // No `where` pelo mesmo motivo do filtro de vendedor acima.
      [Op.and]: [
        literal(
          iaResponde
            ? SEM_ETIQUETA_QUE_SEGURA_COM_IA_RESPONDE_SQL
            : SEM_ETIQUETA_QUE_SEGURA_SQL
        ),
        literal(IA_JA_ATENDEU_SQL),
        literal(
          conversaRecenteSql(
            new Date(Date.now() - DIAS_CONVERSA_RECENTE * 24 * 60 * 60 * 1000)
          )
        )
      ]
    },
    // `unreadMessages` entra na leitura porque o `UpdateTicketService` o zera
    // — ver `restaurarNaoLidas` no fim do laço.
    attributes: ["id", "updatedAt", "unreadMessages"],
    order: [["updatedAt", "ASC"]],
    limit: CANDIDATOS_POR_RODADA
  });

  if (!candidatos.length) return vazio;

  const ids = candidatos.map(t => t.id);

  /*
   * Uma consulta agregada para o lote inteiro, não uma por ticket: o
   * `PainelAoVivoService` já usa esta forma e mede 68 ms sobre as 446 mil
   * mensagens da IBTECH. Um `findOne` por atendimento seriam 200 consultas por
   * rodada, de dez em dez minutos, para sempre.
   *
   * `importedHistory` fica de fora porque a mensagem importada é gravada com a
   * data ORIGINAL dela — ela nunca seria "recente" e, quando fosse (uma
   * importação rodando hoje), afirmaria interação numa conversa em que ninguém
   * falou.
   */
  const recentes: any[] = await Message.findAll({
    where: {
      companyId,
      ticketId: { [Op.in]: ids },
      importedHistory: false,
      createdAt: { [Op.gte]: corte }
    },
    attributes: ["ticketId", [fn("MAX", col("createdAt")), "ultima"]],
    group: ["ticketId"],
    raw: true
  });

  const comMensagemRecente = new Set<number>(
    recentes.map(linha => Number(linha.ticketId))
  );

  const semInteracao = candidatos.filter(t => !comMensagemRecente.has(t.id));

  /*
   * Card em coluna marcada com `manterAgentePausado` **não é devolvido**, e
   * não basta deixar o `ticket.returned` ser engolido lá na frente: devolver
   * mexe no atendimento de verdade — status vai para `pending` e o dono some.
   * O card cairia na FixIA sem gente E sem robô, órfão dos dois lados, que é
   * pior do que o problema que este job existe para resolver.
   *
   * Uma consulta para o lote inteiro, como a das mensagens acima: uma por
   * ticket seriam 200 idas ao banco a cada dez minutos, para sempre.
   */
  let travados = new Set<number>();
  try {
    travados = await ticketsComAgenteTravado(
      companyId,
      semInteracao.map(t => t.id)
    );
  } catch (erro: any) {
    /*
     * Na dúvida, NÃO devolve nenhum. É o inverso do padrão "na dúvida siga" do
     * resto do sistema, e de propósito: aqui seguir significa acordar o robô
     * numa fila humana, e adiar significa esperar dez minutos pela rodada
     * seguinte. O custo dos dois erros não é o mesmo.
     */
    logger.warn(
      `[despausarAgente] empresa ${companyId}: não consegui conferir as colunas travadas, ` +
        `rodada adiada: ${erro?.message || erro}`
    );
    return {
      candidatos: candidatos.length,
      comInteracaoRecente: candidatos.length - semInteracao.length,
      travadosPelaColuna: 0,
      devolvidos: 0,
      falhas: 0,
      adiados: semInteracao.length
    };
  }

  const esfriados = semInteracao.filter(t => !travados.has(t.id));
  const aDevolver = esfriados.slice(0, MAX_POR_RODADA);

  let devolvidos = 0;
  let falhas = 0;

  /*
   * Laço sequencial, não `forEach(async …)` — aquele não espera nada e
   * dispararia as 50 devoluções de uma vez, cada uma com consultas, socket e
   * webhook. É a mesma correção que o fechamento automático já sofreu.
   */
  for (const candidato of aDevolver) {
    try {
      const resultado = await UpdateTicketService({
        // `userId: null` é o estado real depois da devolução: ninguém está com
        // o atendimento. É também o que tira o card da aba Equipe.
        ticketData: { status: "pending", userId: null },
        ticketId: candidato.id,
        companyId,
        /*
         * "system" é o que impede a linha do tempo de CREDITAR quem não fez
         * nada. Sem isto ela escreveria "Fulano devolveu o atendimento para a
         * fila" — e o Fulano estava dormindo; quem devolveu foi este job.
         */
        actionOrigin: "system",
        /*
         * O motivo vai no `ticket.returned` (`motivoDevolucao`) e é por ele que
         * o agente só SOLTA a pausa e espera o cliente chamar de novo, sem
         * responder a pergunta antiga nem puxar conversa (Fabio, 2026-11-30:
         * "quando despausa por essa função ele deve esperar o cliente chamar
         * novamente, não iniciar a conversa"). O botão Devolver e a ação de
         * automação continuam respondendo o que ficou pendente.
         *
         * Com `CHAVE_IA_RESPONDE` ligada na empresa, a bandeira vai junto e o
         * agente responde (ou transfere para o Suporte) quando o cliente falou
         * por último.
         */
        devolucaoAoAgente: {
          motivo: MOTIVO_DEVOLUCAO_INATIVIDADE,
          ...(iaResponde ? { iaResponde: true } : {})
        }
      });

      /*
       * O `UpdateTicketService` ENGOLE o próprio erro: loga e devolve
       * `undefined`. Sem conferir o retorno, um atendimento que não saiu do
       * lugar seria contado como devolvido — foi assim que um script de
       * reclassificação relatou "3 movidos, 0 falhas" com os três ainda no
       * status antigo.
       */
      if (resultado?.ticket?.status === "pending") {
        devolvidos += 1;
        await restaurarNaoLidas(candidato, companyId);
      } else {
        falhas += 1;
        logger.warn(
          `[despausarAgente] ticket ${candidato.id} não mudou de status (empresa ${companyId})`
        );
      }
    } catch (erro: any) {
      falhas += 1;
      logger.error(
        `[despausarAgente] falhou no ticket ${candidato.id} (empresa ${companyId}): ${erro?.message}`
      );
    }
  }

  const resumo: ResumoDaDespausa = {
    candidatos: candidatos.length,
    comInteracaoRecente: candidatos.length - semInteracao.length,
    travadosPelaColuna: semInteracao.length - esfriados.length,
    devolvidos,
    falhas,
    adiados: Math.max(esfriados.length - aDevolver.length, 0)
  };

  if (devolvidos || falhas) {
    logger.info(
      `[despausarAgente] empresa ${companyId}: ${devolvidos} devolvidos para a fila ` +
        `(${minutos} min sem interação${preservaAtendente ? ", só os sem vendedor" : ""}${soClienteEsperando ? ", só com o cliente esperando" : ""}), ` +
        `${resumo.comInteracaoRecente} com conversa recente, ` +
        `${resumo.travadosPelaColuna} em coluna que mantém o agente pausado, ` +
        `${resumo.adiados} adiados para a próxima rodada, ${falhas} falhas`
    );
  }

  return resumo;
};

/**
 * Devolve ao atendimento o contador de não lidas que ele tinha antes.
 *
 * `UpdateTicketService` começa chamando `SetTicketMessagesAsRead`, que **zera
 * `unreadMessages`**. Isso é honesto no botão **Retornar**, apertado por uma
 * pessoa que acabou de ler a conversa; aqui não é: este job não leu nada.
 *
 * Medido em 2026-08-28: **1.843 dos 2.717** atendimentos vencidos têm o
 * contador em 1. Sem isto, a primeira rodada apagaria o badge de "cliente
 * escreveu e ninguém respondeu" em quase dois mil cards — e justamente na aba
 * FixIA, que é onde a equipe procura o que atender.
 *
 * **Restaura o valor exato, nunca um recontado.** O `MarcarComoNaoLidoService`
 * seria o caminho óbvio para reusar, e está errado aqui: ele tem **piso 1**,
 * porque a intenção de quem clica no botão é ver o card marcado. Um
 * atendimento cuja última mensagem foi NOSSA tem zero não lidas, e o piso
 * inventaria um badge em 874 conversas em que quem deve resposta é o cliente.
 *
 * **`silent`** para não carimbar o `updatedAt` de novo: quem devolveu foi o
 * `UpdateTicketService`, e o instante que vale é o dele.
 *
 * Best-effort: falhar aqui não desfaz a devolução, que é o que importa.
 */
const restaurarNaoLidas = async (
  candidato: Ticket,
  companyId: number
): Promise<void> => {
  const naoLidas = Number(candidato.unreadMessages || 0);
  if (naoLidas <= 0) return;

  try {
    await Ticket.update(
      { unreadMessages: naoLidas },
      { where: { id: candidato.id, companyId }, silent: true }
    );

    // O `UpdateTicketService` já emitiu, e emitiu com o contador zerado: sem
    // este segundo aviso a lista mostraria 0 até o F5.
    await EmitTicketUpdate(candidato.id, companyId);
  } catch (erro: any) {
    logger.warn(
      `[despausarAgente] não restaurei o contador do ticket ${candidato.id}: ${erro?.message}`
    );
  }
};

/**
 * O prazo da empresa, em horas.
 *
 * Devolve `null` quando o valor gravado não é um inteiro dentro da faixa — e
 * nesse caso a empresa **não é processada**, em vez de cair no padrão. Um
 * "0,5" digitado por engano cairia calado em 3h, e ninguém teria como
 * descobrir por que o prazo configurado não valia. A tela recusa o valor, mas
 * a linha pode ter vindo de outro caminho.
 */
const horasConfiguradas = async (companyId: number): Promise<number | null> => {
  const guardado = await ListSettingsServiceOne({
    companyId,
    key: CHAVE_HORAS
  });

  const bruto = (guardado?.value ?? "").trim();
  if (!bruto) return HORAS_PADRAO;

  const horas = Number(bruto);

  if (
    !Number.isInteger(horas) ||
    horas < HORAS_MINIMO ||
    horas > HORAS_MAXIMO
  ) {
    logger.warn(
      `[despausarAgente] empresa ${companyId} com prazo inválido ("${bruto}"): ` +
        `nada foi devolvido. O valor precisa ser um inteiro entre ${HORAS_MINIMO} e ${HORAS_MAXIMO}.`
    );
    return null;
  }

  return horas;
};

/**
 * Se a empresa pediu para o atendimento com vendedor ficar como está.
 *
 * Só o "enabled" explícito liga — é a régua de `CHAVE_DESPAUSAR` também. Uma
 * chave nova que nascesse ligada mudaria, num deploy, o que o job já faz nas
 * empresas que o ligaram: elas passariam a NÃO devolver o que devolviam
 * ontem, e o sintoma seria "o agente parou de voltar" sem ninguém ter mexido.
 */
const preservarAtendente = async (companyId: number): Promise<boolean> => {
  const guardado = await ListSettingsServiceOne({
    companyId,
    key: CHAVE_PRESERVA_ATENDENTE
  });
  return guardado?.value === "enabled";
};

const chaveLigada = async (companyId: number, key: string): Promise<boolean> => {
  const guardado = await ListSettingsServiceOne({ companyId, key });
  return guardado?.value === "enabled";
};

/**
 * O prazo em minutos: `despausarAgenteMinutos` quando existe e é válido; senão
 * o `despausarAgenteHoras` de sempre, convertido. Minuto inválido é tratado
 * como o de horas inválido — a empresa não é processada e fica o WARN.
 */
const minutosConfigurados = async (
  companyId: number
): Promise<number | null> => {
  const guardado = await ListSettingsServiceOne({
    companyId,
    key: CHAVE_MINUTOS
  });
  const bruto = (guardado?.value ?? "").trim();

  if (bruto) {
    const minutos = Number(bruto);
    if (
      Number.isInteger(minutos) &&
      minutos >= MINUTOS_MINIMO &&
      minutos <= MINUTOS_MAXIMO
    ) {
      return minutos;
    }
    logger.warn(
      `[despausarAgente] empresa ${companyId} com prazo em minutos inválido ("${bruto}"): ` +
        `nada foi devolvido. O valor precisa ser um inteiro entre ${MINUTOS_MINIMO} e ${MINUTOS_MAXIMO}.`
    );
    return null;
  }

  const horas = await horasConfiguradas(companyId);
  return horas ? horas * 60 : null;
};

export default DespausarAgenteInativoService;
