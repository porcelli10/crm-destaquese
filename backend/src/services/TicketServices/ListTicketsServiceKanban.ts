import { Op, fn, where, col, literal, Filterable, Includeable } from "sequelize";
import { startOfDay, endOfDay, parseISO } from "date-fns";

import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Message from "../../models/Message";
import Queue from "../../models/Queue";
import User from "../../models/User";
import ShowUserService from "../UserServices/ShowUserService";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import { intersection } from "lodash";
import Whatsapp from "../../models/Whatsapp";
import Schedule from "../../models/Schedule";
import TicketCustomField from "../../models/TicketCustomField";
import ContactAgentField from "../../models/ContactAgentField";
import { ehNomeDeVerdade } from "../../helpers/variaveisDaCampanha";
import TicketNote from "../../models/TicketNote";
import TarefasPendentesPorContatoService from "../TaskServices/TarefasPendentesPorContatoService";
import TicketReferral from "../../models/TicketReferral";
import TicketOrigin from "../../models/TicketOrigin";
import resumoDoAnuncio from "../../helpers/resumoDoAnuncio";
import { resumoDeContatoNoCorpo } from "../../helpers/previaDeContatoCompartilhado";
import { pipelinePadrao } from "../PipelineServices/ResolverPipelineService";
import { recorteDoAtendente } from "../../helpers/recorteDoAtendente";
import {
  ehDataCivil,
  fimDoDia,
  inicioDoDia
} from "../../helpers/periodoDoRelatorio";

interface Request {
  searchParam?: string;
  pageNumber?: string;
  status?: string;
  date?: string;
  updatedAt?: string;
  showAll?: string;
  userId: string;
  withUnreadMessages?: string;
  queueIds: number[];
  tags: number[];
  users: number[];
  companyId: number;
  /** Qual funil o quadro está mostrando. Ausente = o padrão da empresa. */
  pipelineId?: number | null;
  /**
   * O período do quadro, em dia civil do Brasil (`AAAA-MM-DD`). Uma ponta só
   * é aceita: "de 01/09 até hoje" é uma pergunta legítima.
   *
   * **Ausente = o quadro inteiro, e isso não é preferência.** Um padrão de
   * "últimos 30 dias" aqui truncaria o quadro de 40 empresas no dia do deploy,
   * e o lojista leria isso como "meus leads sumiram". Quem quer recortar diz.
   */
  dateFrom?: string;
  dateTo?: string;
  /**
   * Qual data o período corta. `"criacao"` (o padrão) é o `Ticket.createdAt`,
   * a mesma régua dos Relatórios e do Dashboard: quando o lead entrou.
   *
   * `"movimentacao"` corta pelo `updatedAt` — "o que se moveu nesta semana".
   * As duas existem porque nesta base o atendimento é **um por contato por
   * conexão e REABRE** em vez de nascer de novo: o `createdAt` é a data da
   * primeira conversa com aquela pessoa, não a da vez em que ela voltou. Ler
   * só por um dos dois campos responderia metade das perguntas.
   */
  campoDeData?: "criacao" | "movimentacao";
  /*
   * Só ESTES atendimentos, com todos os outros filtros valendo. É a
   * atualização em tempo real do quadro: cada mensagem da empresa baixava o
   * quadro inteiro (1,7 MB na IBTECH, 3,8 MB na Maxtec — medido em
   * 2026-10-16), quando só um card tinha mudado. Ticket pedido que não volta
   * é ticket que saiu do recorte, e a tela o tira do quadro.
   */
  ticketIds?: number[];
}

interface Response {
  tickets: Ticket[];
  count: number;
  hasMore: boolean;
}

/*
 * O quadro manda os textos no tamanho do CARD (2026-10-21). Na IBTECH a
 * resposta tinha 2,1 MB para 1.349 cards, e 1,16 MB disso eram três campos
 * que o card corta na tela: o "Resumo da conversa" do agente (315 KB, um
 * parágrafo por card, mostrado numa linha com reticências) e a última
 * mensagem (o card mostra 60 caracteres). O detalhe do card busca os campos
 * inteiros por conta própria; a busca e o CSV do quadro não leem estes dois.
 */
const TETO_DO_CAMPO_NO_CARD = 120;
const CAMPOS_NO_CARD = 2;
const TETO_DA_PREVIA_NO_CARD = 200;

export const cortarParaOCard = (valor: any, teto: number): any =>
  typeof valor === "string" && valor.length > teto
    ? `${valor.slice(0, teto)}…`
    : valor;

const ListTicketsServiceKanban = async ({
  searchParam = "",
  pageNumber = "1",
  queueIds,
  tags,
  users,
  status,
  date,
  updatedAt,
  showAll,
  userId,
  withUnreadMessages,
  companyId,
  pipelineId,
  dateFrom,
  dateTo,
  campoDeData,
  ticketIds: idsPedidos
}: Request): Promise<Response> => {
  let whereCondition: Filterable["where"] = {
    ...recorteDoAtendente(userId),
    queueId: { [Op.or]: [queueIds, null] }
  };
  let includeCondition: Includeable[];

  includeCondition = [
    {
      model: Contact,
      as: "contact",
      attributes: ["id", "name", "number", "email"]
    },
    {
      model: Queue,
      as: "queue",
      attributes: ["id", "name", "color"]
    },
    {
      model: User,
      as: "user",
      attributes: ["id", "name", "profilePicUrl"]
    },
    {
      model: Tag,
      as: "tags",
      attributes: ["id", "name", "color"],
      // Quando o card ENTROU em cada coluna. É a metade de "última
      // modificação" que o `updatedAt` não enxerga: trocar de coluna grava
      // `silent` e não mexe nele. A tela ordena a coluna por isso quando a
      // pessoa pede "última modificação".
      through: { attributes: ["createdAt"] }
    },
    {
      model: Whatsapp,
      as: "whatsapp",
      attributes: ["name", "channel"]
    },
  ];

  if (showAll === "true") {
    whereCondition = {};
  } else {
    whereCondition = {
      ...whereCondition,
      queueId: { [Op.or]: [queueIds, null] }
    };

    // Atendente com conexão padrão vê só os tickets daquela conexão.
    const usuarioLogado = await ShowUserService(userId);
    if (usuarioLogado.whatsappId) {
      whereCondition = {
        ...whereCondition,
        [Op.and]: [
          ...((whereCondition as any)[Op.and] || []),
          { whatsappId: Number(usuarioLogado.whatsappId) }
        ]
      };
    }
  }

  // Inclui os atendimentos FINALIZADOS ("closed") no board: encerrar o
  // atendimento não pode fazer o card sumir da pipeline. Ele permanece na
  // coluna onde estava — ou em "Aberto", se não estava em nenhuma.
  //
  // Mas conversa IMPORTADA do celular fica de fora. O `closed` entrou aqui na
  // premissa de que "fechar é raro nesta operação"; a importação do histórico
  // (Coexistência) a derrubou de vez, trazendo 6.379 atendimentos fechados de
  // uma vez — nenhum deles com etiqueta, ou seja, todos empilhados na coluna
  // padrão. Medido em 2026-08-14: o quadro de um cliente foi de 107 para 4.113
  // cards, e o `react-trello` monta um nó de DOM por card.
  //
  // O critério é o mesmo dos Relatórios e do Dashboard: histórico importado
  // não é trabalho em andamento. E compõe com a limpeza da marca — no instante
  // em que a conversa volta a ser real, `importedHistory` vira false e o card
  // aparece no quadro normalmente.
  whereCondition = {
    ...whereCondition,
    status: { [Op.in]: ["pending", "open", "closed"] },
    importedHistory: false,
    // Atendimento FECHADO que nunca teve uma única mensagem não é conversa
    // nem lead: não há nada a fazer com ele. Medido em 2026-08-14: uma empresa
    // tinha 5.986 assim — lista importada em massa, fechada de uma vez, 95,6%
    // do quadro dela e toda na coluna padrão.
    //
    // Só alcança o que está FECHADO, e isso não é detalhe: lead criado pela
    // API nasce `open` (CreateKanbanCardService), então um lead novo — que
    // legitimamente ainda não tem mensagem — continua aparecendo. Conferido na
    // base inteira: zero tickets pending/open sem mensagem.
    //
    // O `companyId` entra no EXISTS para casar com o índice
    // `idx_ms_company_id_ticket_id`, cuja primeira coluna é ele.
    //
    // **Lead POSTO num funil não é lixo, mesmo sem mensagem** (2026-08-27).
    // A roleta premiada criou o caso que esta guarda não previa: o lead nasce
    // `closed` de propósito — quem preencheu um formulário não está esperando
    // resposta, e pô-lo em `pending` inflaria a fila que a equipe usa para se
    // organizar — e, tendo só preenchido o formulário, ele não tem mensagem
    // nenhuma. O card sumia do quadro, e o lojista lia isso como "a campanha
    // não cadastrou no funil que eu selecionei".
    //
    // O que separa um do outro é a INTENÇÃO, e o `pipelineId` a registra:
    // alguém, ou uma campanha, pôs aquele card naquele quadro. Medido na base
    // inteira no dia: 6 atendimentos fechados sem mensagem, e só 1 com funil —
    // justamente o lead da roleta. Os outros 5 seguem escondidos.
    //
    // **A coluna NÃO entra nesta conta, e isso foi medido.** Um
    // `EXISTS` sobre `TicketTags` cobriria o ticket que tem coluna e não tem
    // funil — existem 494 assim, legado de antes dos funis —, mas entre os
    // fechados SEM mensagem, que é o único caso que esta guarda decide, são
    // **zero**. E ele custa caro: na empresa 9 a consulta foi de 25 ms para
    // 251 ms, dez vezes, no caminho mais pesado do quadro. Daqui para a
    // frente o buraco não se abre: quem atribui coluna é o
    // `SetTicketKanbanColumnService`, que carimba o funil dela, e as 107
    // colunas da base têm funil.
    [Op.and]: [
      literal(
        `("Ticket"."status" <> 'closed'
           OR "Ticket"."pipelineId" IS NOT NULL
           OR EXISTS (
             SELECT 1 FROM "Messages" m
             WHERE m."ticketId" = "Ticket"."id"
               AND m."companyId" = "Ticket"."companyId"
           ))`
      )
    ]
  };

  if (searchParam) {
    const sanitizedSearchParam = searchParam.toLocaleLowerCase().trim();

    includeCondition = [
      ...includeCondition,
      {
        model: Message,
        as: "messages",
        attributes: ["id", "body"],
        where: {
          body: where(
            fn("LOWER", col("body")),
            "LIKE",
            `%${sanitizedSearchParam}%`
          )
        },
        required: false,
        duplicating: false
      }
    ];

    whereCondition = {
      ...whereCondition,
      [Op.or]: [
        {
          "$contact.name$": where(
            fn("LOWER", col("contact.name")),
            "LIKE",
            `%${sanitizedSearchParam}%`
          )
        },
        { "$contact.number$": { [Op.like]: `%${sanitizedSearchParam}%` } },
        {
          "$message.body$": where(
            fn("LOWER", col("body")),
            "LIKE",
            `%${sanitizedSearchParam}%`
          )
        }
      ]
    };
  }

  // ATENÇÃO: este ramo SUBSTITUI o where inteiro, e não compõe. O quadro nunca
  // manda `withUnreadMessages` — quem manda é a lista de atendimentos, por
  // outro serviço —, então ele é caminho morto aqui. É por isso que tudo o que
  // precisa valer sempre (o período, o funil, a empresa) vem depois dele.
  if (withUnreadMessages === "true") {
    const user = await ShowUserService(userId);
    const userQueueIds = user.queues.map(queue => queue.id);

    whereCondition = {
      ...recorteDoAtendente(userId),
      queueId: { [Op.or]: [userQueueIds, null] },
      unreadMessages: { [Op.gt]: 0 }
    };
  }

  if (Array.isArray(tags) && tags.length > 0) {
    const ticketsTagFilter: any[] | null = [];
    for (let tag of tags) {
      const ticketTags = await TicketTag.findAll({
        where: { tagId: tag }
      });
      if (ticketTags) {
        ticketsTagFilter.push(ticketTags.map(t => t.ticketId));
      }
    }

    const ticketsIntersection: number[] = intersection(...ticketsTagFilter);

    whereCondition = {
      ...whereCondition,
      id: {
        [Op.in]: ticketsIntersection
      }
    };
  }

  if (Array.isArray(users) && users.length > 0) {
    const ticketsUserFilter: any[] | null = [];
    for (let user of users) {
      const ticketUsers = await Ticket.findAll({
        where: { userId: user }
      });
      if (ticketUsers) {
        ticketsUserFilter.push(ticketUsers.map(t => t.id));
      }
    }

    const ticketsIntersection: number[] = intersection(...ticketsUserFilter);

    whereCondition = {
      ...whereCondition,
      id: {
        [Op.in]: ticketsIntersection
      }
    };
  }

  /*
   * O PERÍODO do quadro.
   *
   * Empilha em `Op.and` — nunca substitui o `whereCondition`. Os dois filtros
   * de um dia logo abaixo faziam isso (`whereCondition = { createdAt: ... }`) e
   * levavam embora, de uma vez, o recorte do atendente, o `status`, o
   * `importedHistory` e a guarda do fechado sem mensagem: um atendente com
   * data escolhida passaria a ver o quadro de todo mundo, e o lixo importado
   * voltaria. Nenhum caller mandava aqueles dois campos, então o defeito
   * nunca apareceu — e é assim que ele estrearia.
   *
   * **E fica DEPOIS do ramo de "só não lidos"**, que ainda substitui o where
   * inteiro. À frente dele, o recorte que a pessoa escolheu na tela seria
   * engolido por um interruptor que o quadro nem tem — e o sintoma seria o
   * filtro não fazer nada, sem uma linha de log.
   */
  const periodo: any[] = [];

  if (ehDataCivil(dateFrom)) {
    periodo.push({ [Op.gte]: inicioDoDia(dateFrom as string) });
  }
  if (ehDataCivil(dateTo)) {
    periodo.push({ [Op.lte]: fimDoDia(dateTo as string) });
  }

  if (periodo.length) {
    // Uma condição por ponta, e não um `Op.between`: com uma ponta só — "de
    // 01/09 até hoje" — o `between` exigiria inventar a outra.
    const coluna = campoDeData === "movimentacao" ? "updatedAt" : "createdAt";

    whereCondition = {
      ...whereCondition,
      [Op.and]: [
        ...((whereCondition as any)[Op.and] || []),
        ...periodo.map(condicao => ({ [coluna]: condicao }))
      ]
    };
  }

  // Um DIA só, no formato antigo (`date` / `updatedAt`). Nenhuma tela manda
  // isto hoje; quem recorta é o período acima. Ficam compondo pela mesma razão
  // que o bloco de cima explica.
  if (date) {
    whereCondition = {
      ...whereCondition,
      [Op.and]: [
        ...((whereCondition as any)[Op.and] || []),
        {
          createdAt: {
            [Op.between]: [
              +startOfDay(parseISO(date)),
              +endOfDay(parseISO(date))
            ]
          }
        }
      ]
    };
  }

  if (updatedAt) {
    whereCondition = {
      ...whereCondition,
      [Op.and]: [
        ...((whereCondition as any)[Op.and] || []),
        {
          updatedAt: {
            [Op.between]: [
              +startOfDay(parseISO(updatedAt)),
              +endOfDay(parseISO(updatedAt))
            ]
          }
        }
      ]
    };
  }

  whereCondition = {
    ...whereCondition,
    companyId
  };

  /*
   * O funil do quadro.
   *
   * `Tickets.pipelineId` NULO quer dizer "o padrão da empresa", nunca
   * "nenhum" — é o que faz os 39 mil atendimentos anteriores aos funis
   * continuarem aparecendo no quadro principal sem terem sido carimbados um a
   * um. Por isso o padrão aceita os dois valores e os demais funis aceitam só
   * o próprio: sem essa distinção, ou o card sem carimbo sumiria de todo lugar,
   * ou apareceria em TODOS os quadros ao mesmo tempo.
   */
  const padrao = await pipelinePadrao(companyId);
  const funil = pipelineId || padrao?.id || null;

  if (funil) {
    whereCondition = {
      ...whereCondition,
      [Op.and]: [
        ...((whereCondition as any)[Op.and] || []),
        funil === padrao?.id
          ? { [Op.or]: [{ pipelineId: funil }, { pipelineId: null }] }
          : { pipelineId: funil }
      ]
    };
  }

  // Empilha, como o período: o recorte do atendente, o funil e o status
  // continuam valendo — senão a atualização de um card traria de volta um
  // ticket que o quadro completo não mostraria.
  if (idsPedidos) {
    whereCondition = {
      ...whereCondition,
      [Op.and]: [
        ...((whereCondition as any)[Op.and] || []),
        { id: { [Op.in]: idsPedidos } }
      ]
    };
  }

  const { count, rows: tickets } = await Ticket.findAndCountAll({
    where: whereCondition,
    // Só o que o card mostra. Sem esta lista o Sequelize traz as ~30 colunas do
    // ticket, e as que o Kanban nunca usa (`dataWebhook`, `flowWebhook`,
    // `lastFlowId`, `hashFlowId`, `typebotSessionId`, `promptId`,
    // `integrationId`, `amountUsedBotQueues`, `chatbot`…) eram metade dos
    // 960 bytes que cada card custava. O tempo daqui é de REDE: medido em
    // 2026-08-14, o servidor respondia em 0,18 s e a transferência levava
    // 0,47 s.
    //
    // **As chaves estrangeiras são obrigatórias nesta lista** — é por
    // `contactId`, `queueId`, `userId` e `whatsappId` que o Sequelize liga os
    // includes. Sem elas os includes voltam nulos, e o `id` é o que amarra as
    // etiquetas (belongsToMany). Mesma armadilha já documentada nos Relatórios
    // e no quadro de O.S.
    attributes: [
      "id",
      "uuid",
      "status",
      "lastMessage",
      // Quem falou por último — o card acende o aviso de "sem resposta" com
      // ele. Custa zero: é uma coluna do próprio Ticket, não uma consulta a
      // mais em Messages.
      "lastMessageFromMe",
      // "Assumido no WA" no lugar da foto quando foi pelo aparelho.
      "acceptedVia",
      "value",
      "saleChannel",
      "isGroup",
      "unreadMessages",
      "createdAt",
      "updatedAt",
      "contactId",
      "queueId",
      "userId",
      "whatsappId",
      "companyId"
    ],
    include: includeCondition,
    distinct: true,
    order: [["updatedAt", "DESC"]],
    subQuery: false
  });

  // Anexa o próximo agendamento (mensagem futura ainda não enviada) de cada
  // ticket, para exibição no card do Kanban.
  const ticketIds = tickets.map(t => t.id);
  if (ticketIds.length) {
    const schedules = await Schedule.findAll({
      where: {
        ticketId: { [Op.in]: ticketIds },
        sentAt: { [Op.is]: null },
        sendAt: { [Op.gte]: new Date() }
      },
      attributes: ["id", "ticketId", "body", "sendAt"],
      order: [["sendAt", "ASC"]]
    });

    const nextByTicket: Record<number, Schedule> = {};
    for (const s of schedules) {
      if (!nextByTicket[s.ticketId]) nextByTicket[s.ticketId] = s; // asc => o mais próximo
    }

    tickets.forEach(t =>
      t.setDataValue("nextSchedule" as any, nextByTicket[t.id] || null)
    );

    // Campos personalizados (preenchidos via API) para exibição no card.
    const customFields = await TicketCustomField.findAll({
      where: {
        ticketId: { [Op.in]: ticketIds },
        // "_..." são marcadores internos de automação, não exibidos no card
        name: { [Op.notLike]: "\\_%" }
      },
      attributes: ["id", "ticketId", "name", "value"],
      order: [["id", "ASC"]]
    });

    const cfByTicket: Record<number, any[]> = {};
    for (const cf of customFields) {
      (cfByTicket[cf.ticketId] = cfByTicket[cf.ticketId] || []).push({
        id: cf.id,
        name: cf.name,
        value: cortarParaOCard(cf.value, TETO_DO_CAMPO_NO_CARD)
      });
    }

    /*
     * Só os DOIS primeiros vão ao quadro, e o total ao lado: o card mostra
     * dois campos e "+N campos · clique para ver" (2026-10-21; com todos, eram
     * 320 KB na IBTECH). O `nomeDoLead` abaixo lê o `cfByTicket` inteiro, não
     * esta lista.
     */
    tickets.forEach(t => {
      const lista = cfByTicket[t.id] || [];
      t.setDataValue("customFields" as any, lista.slice(0, CAMPOS_NO_CARD));
      t.setDataValue("customFieldsTotal" as any, lista.length);
    });

    /*
     * O nome do lead quando o CONTATO não tem nome — o nome gravado é o
     * próprio telefone (aceite pelo celular, contato nascido de mensagem).
     * Nesses cards o título repetia o número duas vezes. Vale, nesta ordem, o
     * "Nome" da ficha do cliente e o "Nome" dos campos do card; sem nenhum
     * dos dois, `null` e a tela segue com o que tem.
     *
     * Só consulta a ficha dos contatos SEM nome, e só a linha "Nome".
     */
    const semNome = tickets.filter(
      t => !ehNomeDeVerdade((t as any).contact?.name)
    );
    if (semNome.length) {
      const fichas = await ContactAgentField.findAll({
        where: {
          companyId,
          contactId: { [Op.in]: semNome.map(t => Number(t.contactId)) },
          name: { [Op.iLike]: "nome" }
        },
        attributes: ["contactId", "value"]
      });
      const nomePorContato: Record<number, string> = {};
      for (const f of fichas) {
        const v = String(f.value || "").trim();
        if (ehNomeDeVerdade(v)) nomePorContato[f.contactId] = v;
      }
      for (const t of semNome) {
        const doCard = (cfByTicket[t.id] || []).find(
          cf =>
            String(cf.name || "").trim().toLowerCase() === "nome" &&
            ehNomeDeVerdade(cf.value)
        );
        const nome =
          nomePorContato[Number(t.contactId)] ||
          (doCard ? String(doCard.value).trim() : null);
        t.setDataValue("nomeDoLead" as any, nome);
      }
    }

    /*
     * As notas do atendimento, para o card: a MAIS RECENTE e quantas há. É o
     * histórico das tentativas de contato ("liguei, caixa postal; pediu
     * retorno amanhã") — e é a última que responde "em que pé está". As
     * outras ficam no modal de detalhes.
     *
     * Mesmo caminho dos campos personalizados: um `findAll` pelos ids e
     * `setDataValue`. Só `ticketId`, texto, data e o nome de quem escreveu —
     * a nota vai cortada no card, então nada aqui pesa.
     */
    const notas = await TicketNote.findAll({
      where: { ticketId: { [Op.in]: ticketIds } },
      attributes: ["id", "ticketId", "note", "createdAt"],
      include: [{ model: User, as: "user", attributes: ["id", "name"] }],
      order: [["createdAt", "DESC"]]
    });

    const notasPorTicket: Record<
      number,
      { total: number; ultima: any | null }
    > = {};
    for (const n of notas) {
      const atual = notasPorTicket[n.ticketId];
      if (atual) {
        atual.total += 1;
        continue;
      }
      notasPorTicket[n.ticketId] = {
        total: 1,
        ultima: {
          id: n.id,
          note: n.note,
          createdAt: n.createdAt,
          userName: (n as any).user?.name ?? null
        }
      };
    }

    tickets.forEach(t =>
      t.setDataValue(
        "notas" as any,
        notasPorTicket[t.id] || { total: 0, ultima: null }
      )
    );

    /*
     * As tarefas PENDENTES do CONTATO, para o card: a mais próxima do prazo
     * e quantas há. Mesmo caminho das notas — uma consulta em lote, e o card
     * mostra uma linha (`ticket.tarefas`). Pelo contato, e não pelo ticket:
     * o mesmo cliente com card em dois funis vê a tarefa nos dois, como a
     * O.S. — ver o comentário do serviço.
     */
    const tarefasPorContato = await TarefasPendentesPorContatoService(
      tickets.map(t => Number(t.contactId))
    );
    tickets.forEach(t =>
      t.setDataValue(
        "tarefas" as any,
        tarefasPorContato[Number(t.contactId)] || { total: 0, proxima: null }
      )
    );

    /*
     * De qual anúncio o lead veio, para aparecer no card.
     *
     * ## Consulta à parte, e não um `include`
     *
     * É o mesmo caminho do agendamento e dos campos personalizados logo
     * acima. Um `include` traria o referral inteiro por linha, e o que o card
     * usa é uma frase: aqui dá para escolher coluna a coluna e resumir antes
     * de mandar. Também mantém o `findAll` principal — que já carrega o
     * belongsToMany de etiquetas — fora do alcance da armadilha de paginação
     * documentada nos Relatórios.
     *
     * ## O `ctwaClid` NÃO sai daqui
     *
     * É o identificador do clique de uma pessoa real num anúncio. A rota de
     * conversão já o mantém fora da resposta de propósito, e um payload de
     * Kanban com 6.522 cards é o último lugar onde ele deveria estar. A tela
     * não precisa dele para nada.
     *
     * ## O corpo vai resumido
     *
     * `resumoDoAnuncio` explica por quê: o corpo cru tem 529 caracteres em
     * média e o quadro não pagina. O corpo completo continua saindo em
     * `GET /kanban/tickets/:id/conversion`, que é por ticket.
     */
    const referrals = await TicketReferral.findAll({
      where: { ticketId: { [Op.in]: ticketIds }, companyId },
      attributes: [
        "id",
        "ticketId",
        "sourceId",
        "sourceType",
        // headline e body sao lidos pelo `resumoDoAnuncio` e NAO vao na
        // resposta — o que sai e a frase ja resumida.
        "headline",
        "body"
      ],
      order: [["id", "ASC"]]
    });

    const referralPorTicket: Record<number, any> = {};
    for (const r of referrals) {
      // Um ticket tem um referral. Se houver mais de um (regravação), o
      // primeiro é o do clique original — é o que descreve a origem.
      if (referralPorTicket[r.ticketId]) continue;
      referralPorTicket[r.ticketId] = {
        sourceId: r.sourceId,
        sourceType: r.sourceType,
        // Sem `sourceUrl` e sem `body`: o card nao abre o anuncio nem mostra
        // o texto completo. Os dois saem na rota de conversao, que e por
        // ticket — mandar aqui seria peso num payload de milhares de cards
        // para um campo que ninguem le.
        resumo: resumoDoAnuncio(r)
      };
    }

    tickets.forEach(t =>
      t.setDataValue("referral" as any, referralPorTicket[t.id] || null)
    );

    /*
     * A origem que NÃO vem da plataforma — o marcador de texto que a landing
     * page do cliente planta no wa.me ("Olá, vim do Google...").
     *
     * ## Por que uma segunda consulta, e não um join com a de cima
     *
     * São tabelas com donos diferentes: `TicketReferrals` é escrita pelo
     * webhook da Meta e alimenta a Conversions API; `TicketOrigins` é escrita
     * pelo detector de marcador. Juntá-las numa consulta só amarraria as duas
     * a um formato comum, que é exatamente o que a separação evita.
     *
     * ## A precedência é resolvida AQUI, não na tela
     *
     * Havendo os dois, o referral da Meta vence: ele vem da plataforma, e o
     * marcador vem de um texto que o cliente podia ter apagado antes de
     * enviar. Decidir isso no frontend faria o card e o modal de detalhes
     * escolherem sozinhos, e um dia discordarem.
     */
    const origens = await TicketOrigin.findAll({
      where: { ticketId: { [Op.in]: ticketIds }, companyId },
      // O grupo vai junto: é a marca dentro da campanha ("Importadas A ›
      // Miele"), e é o que o card precisa escrever quando a campanha é por
      // marca. A palavra-chave fica para o detalhe — são até 6.522 cards de
      // uma vez, e ela é texto que ninguém lê na coluna.
      attributes: ["ticketId", "plataforma", "campanha", "grupo"]
    });

    const origemPorTicket: Record<number, any> = {};
    for (const o of origens) {
      origemPorTicket[o.ticketId] = {
        plataforma: o.plataforma,
        campanha: o.campanha || null,
        grupo: o.grupo || null
      };
    }

    tickets.forEach(t =>
      t.setDataValue(
        "origem" as any,
        // Referral da Meta na frente. O card lê um campo só.
        t.getDataValue("referral" as any) ? null : origemPorTicket[t.id] || null
      )
    );
  }

  /*
   * A prévia da última mensagem, já no tamanho do card. O card mostra 60
   * caracteres; vinham até 4.800 (contato compartilhado é JSON com o vCard em
   * base64). O contato vira a frase AQUI, antes do corte — cortado, o JSON
   * deixaria de ser lido pela tela.
   */
  tickets.forEach(t => {
    const ultima = t.getDataValue("lastMessage" as any);
    if (typeof ultima !== "string") return;
    const previa =
      resumoDeContatoNoCorpo(ultima) ||
      cortarParaOCard(ultima, TETO_DA_PREVIA_NO_CARD);
    if (previa !== ultima) t.setDataValue("lastMessage" as any, previa);
  });

  return {
    tickets,
    count,
    hasMore: false
  };
};

export default ListTicketsServiceKanban;