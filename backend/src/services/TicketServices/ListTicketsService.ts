import { Op, col, fn, literal, Filterable, Includeable } from "sequelize";
import { startOfDay, endOfDay, parseISO } from "date-fns";

import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Message from "../../models/Message";
import Queue from "../../models/Queue";
import User from "../../models/User";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import Whatsapp from "../../models/Whatsapp";
import {
  canalTemJanela,
  entradaQueAbreJanela
} from "../../helpers/janelaDeConversa";
import { condicaoDeJanela } from "../../helpers/filtroDeJanela";
import { recorteDoAtendente } from "../../helpers/recorteDoAtendente";
import IdsDaBuscaDeAtendimentos from "./IdsDaBuscaDeAtendimentos";
import {
  condicaoDeMensagem,
  trechoDaMensagemAchada
} from "../../helpers/buscaDeAtendimentos";
import OsEmAndamentoPorContatoService from "../ServiceOrderServices/OsEmAndamentoPorContatoService";
import { STATUS_QUE_ENCERRAM } from "../ServiceOrderServices/serviceOrderStatus";
import { ticketsEmQueParticipa } from "./EhParticipanteDoTicket";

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
  /** "qualquer uma" — o seletor da faixa de filtros da lista. */
  anyTags?: number[];
  excludeTags?: number[];
  users: number[];
  whatsapps?: number[];
  companyId: number;
  isGroup?: string;
  /** "true": só atendimentos cujo contato tem O.S. em andamento. */
  comOs?: string;
  /** "aberta" | "acabando" | "fechada": estado da janela de 24h (só canal oficial). */
  janela?: string;
}

interface Response {
  tickets: Ticket[];
  count: number;
  hasMore: boolean;
}

const ListTicketsService = async ({
  searchParam = "",
  pageNumber = "1",
  queueIds,
  tags,
  anyTags,
  excludeTags,
  users,
  whatsapps,
  status,
  date,
  updatedAt,
  showAll,
  userId,
  withUnreadMessages,
  companyId,
  isGroup,
  comOs,
  janela
}: Request): Promise<Response> => {
  /*
   * O recorte BASE da tela: "os meus OU os pendentes". Ele é o que um
   * atendente vê sem pedir mais nada.
   *
   * **Filtrar por atendente o substitui**, do mesmo jeito que o "Mostrar
   * todos" já substituía. Ele era empilhado em `Op.and` por cima do recorte,
   * e o resultado era `(userId = eu OU status = pending) AND userId = fulano`
   * — que numa aba de `open` não pode casar com nada: o ticket é de outra
   * pessoa (falha a primeira ponta) e não está pendente (falha a segunda).
   * Escolher um atendente na aba Equipe devolvia **lista vazia**, sempre, e
   * ninguém tinha como saber por quê. Só funcionava com o "Mostrar todos"
   * ligado, por acidente: era ele que tirava o recorte do caminho.
   *
   * Pedir "os do fulano" é o mesmo tipo de pedido que "todos", e o filtro só
   * é oferecido a quem pode ver a empresa inteira (`tickets-manager:showall`
   * nas regras do frontend) — as abas Resolvidos, Grupos e Busca já mandam
   * `showAll` para qualquer perfil.
   */
  const filtrandoPorAtendente = Array.isArray(users) && users.length > 0;
  const recorteBase =
    showAll === "true" || filtrandoPorAtendente
      ? {}
      : recorteDoAtendente(userId);

  /*
   * Conexão padrão do atendente. Quando está configurada e o atendente não
   * tem "ver todas", só os tickets daquela conexão aparecem — pending e sem
   * dono de outras conexões ficam invisíveis. Buscamos antes de qualquer
   * bloco para poder reusar no bloco "só não lidos" que reconstrói o where.
   */
  let whatsappIdDoAtendente: number | null = null;
  if (showAll !== "true" && !filtrandoPorAtendente) {
    // Só vale para usuário DA empresa: na visita, o super traz a conexão da
    // empresa dele, e ela esvaziava a lista do cliente visitado.
    const usuarioLogado = await User.findByPk(userId, {
      attributes: ["whatsappId", "companyId"]
    });
    if (
      usuarioLogado?.whatsappId &&
      Number(usuarioLogado.companyId) === Number(companyId)
    ) {
      whatsappIdDoAtendente = Number(usuarioLogado.whatsappId);
    }
  }

  let whereCondition: Filterable["where"] = {
    ...recorteBase,
    queueId: { [Op.or]: [queueIds, null] }
  };
  let includeCondition: Includeable[];

  includeCondition = [
    {
      model: Contact,
      as: "contact",
      attributes: ["id", "name", "number", "email", "profilePicUrl"]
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
      model: Whatsapp,
      as: "whatsapp",
      // `channel` porque a bolinha da janela de 24h só faz sentido no canal
      // oficial: nos outros não há janela, e um indicador ali afirmaria um
      // bloqueio que não existe. Campo curto, num `belongsTo` — não passa
      // perto da armadilha de paginação do `belongsToMany` das etiquetas.
      attributes: ["id", "name", "channel", "createdAt"]
    },
  ];

  if (status) {
    whereCondition = {
      ...whereCondition,
      status
    };
  }

  /*
   * A busca é resolvida FORA desta consulta, e essa é a correção que importa.
   *
   * Antes ela punha um `include` de `Message` (que é `hasMany`) com `where`
   * aqui dentro. Com `subQuery: false`, o `limit: 40` cai sobre as LINHAS DO
   * JOIN: um atendimento com cinco mensagens contendo o termo ocupa cinco
   * vagas. Medido em 2026-09-10 buscando "maria" na IBTECH — a API devolveu
   * **15 cards** com `count: 251`, e como o `offset` anda de 40 em 40,
   * **~25 atendimentos por página eram pulados em silêncio**. O contato
   * procurado podia estar exatamente ali: é isso que se lê como "não acha".
   *
   * A mesma armadilha das etiquetas em 2026-08-26, com a mesma correção —
   * resolver fora e filtrar por id. Ver `IdsDaBuscaDeAtendimentos`.
   *
   * De quebra, o `Op.or` da busca antiga SOBRESCREVIA o `Op.or` do recorte
   * base (`meus OU pendentes`): buscar alargava o que um atendente comum
   * enxergava. Agora empilha em `Op.and`, como os filtros de atendente e de
   * conexão.
   */
  let idsDeContatoDaBusca: number[] = [];
  // Atendimentos que a busca achou numa MENSAGEM: o card mostra qual.
  let idsDaBuscaPeloCorpo = new Set<number>();

  if (searchParam && String(searchParam).trim()) {
    const { contactIds, ticketIds } = await IdsDaBuscaDeAtendimentos({
      companyId,
      termo: String(searchParam).trim()
    });

    idsDeContatoDaBusca = contactIds;
    idsDaBuscaPeloCorpo = new Set(ticketIds);

    const alternativas: any[] = [];

    if (contactIds.length) {
      alternativas.push({ contactId: { [Op.in]: contactIds } });
    }

    if (ticketIds.length) {
      alternativas.push({ id: { [Op.in]: ticketIds } });
    }

    /*
     * Nada casou: a condição impossível é DELIBERADA. Sem ela o `where` ficaria
     * sem o recorte da busca e a tela mostraria a lista inteira como se o termo
     * não existisse — o pior resultado possível para quem acabou de digitar.
     */
    whereCondition = {
      ...whereCondition,
      [Op.and]: [
        ...((whereCondition as any)[Op.and] || []),
        alternativas.length ? { [Op.or]: alternativas } : { id: null }
      ]
    };
  }

  if (date) {
    whereCondition = {
      createdAt: {
        [Op.between]: [+startOfDay(parseISO(date)), +endOfDay(parseISO(date))]
      }
    };
  }

  if (updatedAt) {
    whereCondition = {
      updatedAt: {
        [Op.between]: [
          +startOfDay(parseISO(updatedAt)),
          +endOfDay(parseISO(updatedAt))
        ]
      }
    };
  }

  if (withUnreadMessages === "true") {
    whereCondition = {
      ...recorteBase,
      queueId: { [Op.or]: [queueIds, null] },
      unreadMessages: { [Op.gt]: 0 }
    };
  }

  // Aplica o filtro de conexão do atendente depois de qualquer bloco que
  // reconstrua o whereCondition (withUnreadMessages acima).
  if (whatsappIdDoAtendente) {
    whereCondition = {
      ...whereCondition,
      [Op.and]: [
        ...((whereCondition as any)[Op.and] || []),
        { whatsappId: whatsappIdDoAtendente }
      ]
    };
  }

  /*
   * Dois filtros de etiqueta, porque são duas perguntas:
   *
   * - `tags`: tem TODAS estas. É o que a aba Suporte usa (`[idDaSuporte]`) —
   *   uma exigência, não uma escolha.
   * - `anyTags`: tem QUALQUER UMA. É o seletor da faixa de filtros, que desde
   *   2026-09-17 vale para todas as abas. Ali a pergunta é "quem está com IA
   *   Liberada ou IA Pausada", e com E marcar dois estados excludentes
   *   devolvia lista vazia — o defeito que o filtro de atendente teve até
   *   2026-08-19. Os dois convivem: na aba Suporte com o seletor preenchido
   *   sai "tem Suporte E (tem A ou B)".
   *
   * Subconsulta, e não um `findAll` por etiqueta trazendo os ids para o Node
   * (era assim, com `intersection` do lodash por cima): "Orgânico" na IBTECH
   * está em 1.973 atendimentos, e cada clique carregava a lista inteira só
   * para montar um `IN (...)`. Os ids são conferidos antes de entrar no SQL
   * cru.
   *
   * `Op.and` e não `id` na raiz, pela mesma razão dos blocos abaixo: assim
   * etiqueta, exclusão por etiqueta, atendente e conexão convivem em qualquer
   * ordem, restringindo o recorte base em vez de substituí-lo.
   */
  const idsDeEtiqueta = (lista: unknown): number[] =>
    (Array.isArray(lista) ? lista : [])
      .map(Number)
      .filter(id => Number.isInteger(id) && id > 0);
  const temEtiquetas = (ids: number[]) =>
    literal(
      `"Ticket"."id" IN (SELECT "ticketId" FROM "TicketTags" WHERE "tagId" IN (${ids.join(
        ","
      )}))`
    );

  const todasAsEtiquetas = idsDeEtiqueta(tags);
  const qualquerEtiqueta = idsDeEtiqueta(anyTags);
  if (todasAsEtiquetas.length > 0 || qualquerEtiqueta.length > 0) {
    whereCondition = {
      ...whereCondition,
      [Op.and]: [
        ...((whereCondition as any)[Op.and] || []),
        ...todasAsEtiquetas.map(id => temEtiquetas([id])),
        ...(qualquerEtiqueta.length ? [temEtiquetas(qualquerEtiqueta)] : [])
      ]
    };
  }

  // Exclusão por tag. Serve à aba "Aguardando": quando um ticket recebe a tag
  // de Suporte ele passa a ser listado na aba Suporte, e precisa sair daqui —
  // senão o mesmo atendimento apareceria em dois lugares esperando alguém.
  //
  // Depois de aceito o ticket vira `open` e aparece em "Atendendo" mesmo com a
  // tag, o que é o comportamento desejado: a exclusão vale só para os
  // pendentes.
  //
  // Usa `Op.and` em vez de sobrescrever `id`, para conviver com o filtro de
  // inclusão acima caso os dois cheguem juntos.
  if (Array.isArray(excludeTags) && excludeTags.length > 0) {
    const ticketTags = await TicketTag.findAll({
      where: { tagId: { [Op.in]: excludeTags } },
      attributes: ["ticketId"]
    });
    const excluir = [...new Set(ticketTags.map(t => t.ticketId))];

    if (excluir.length > 0) {
      whereCondition = {
        ...whereCondition,
        [Op.and]: [
          ...((whereCondition as any)[Op.and] || []),
          { id: { [Op.notIn]: excluir } }
        ]
      };
    }
  }

  // Filtro por atendente. É OU, não E — um ticket tem UM dono.
  //
  // Era uma interseção (`intersection` do lodash) sobre os ids de cada
  // atendente, como o filtro de etiquetas logo acima. Para etiqueta aquilo faz
  // sentido: um ticket tem várias, e cruzar responde "tem todas estas". Para
  // atendente não existe interseção possível — os conjuntos são disjuntos por
  // definição, e escolher DUAS pessoas devolvia SEMPRE lista vazia. Passava
  // despercebido porque o filtro só existia dentro da aba de Busca, onde quase
  // ninguém marcava mais de um.
  //
  // A consulta que montava aquilo também era cara e larga: um `findAll` por
  // atendente, sem `companyId` e sem `attributes`, trazia a linha inteira de
  // TODOS os tickets daquele usuário em qualquer empresa para dentro do Node.
  // Não vazava (o `companyId` do where principal filtrava depois), mas na base
  // do Igor são dezenas de milhares de linhas por clique.
  //
  // `Op.and` e não `userId` na raiz: o bloco de exclusão por etiqueta acima
  // também empilha ali, e assim os dois convivem em qualquer ordem — de
  // quebra, etiqueta + atendente juntos passaram a funcionar, o que antes não
  // acontecia porque os dois sobrescreviam a mesma chave `id`.
  //
  // Quem tira o recorte "meus OU pendentes" do caminho é o `recorteBase` lá
  // em cima: sem isso, este `AND` devolvia lista vazia — ver o comentário
  // dele.
  if (Array.isArray(users) && users.length > 0) {
    whereCondition = {
      ...whereCondition,
      [Op.and]: [
        ...((whereCondition as any)[Op.and] || []),
        { userId: { [Op.in]: users } }
      ]
    };
  }

  // Filtro por conexão. Mesma forma do filtro de atendente logo acima, e pelo
  // mesmo motivo: um ticket pertence a UMA conexão, então é OU — cruzar duas
  // devolveria sempre lista vazia.
  //
  // `Op.and` e não `whatsappId` na raiz: o where base traz um `Op.or`
  // (`meus OU pendentes`), e a exclusão por etiqueta e o filtro de atendente
  // também empilham ali. Assim os quatro convivem em qualquer ordem, e o
  // recorte base é RESTRINGIDO, nunca substituído.
  //
  // Atendimento sem conexão (`whatsappId` nulo, de conexão recriada) fica de
  // fora quando há filtro — ele não é daquela conexão. É de propósito que a
  // regra não copie a do filtro de fila, onde "sem fila" aparece sempre: lá o
  // nulo é o caso normal (2.209 de 2.209 atendimentos em aberto não têm fila) e
  // tratá-lo como estrito esvaziaria a tela. Aqui é o contrário — são 298
  // órfãos no banco inteiro, todos em empresas de uma conexão só, onde este
  // filtro nem aparece.
  if (Array.isArray(whatsapps) && whatsapps.length > 0) {
    whereCondition = {
      ...whereCondition,
      [Op.and]: [
        ...((whereCondition as any)[Op.and] || []),
        { whatsappId: { [Op.in]: whatsapps } }
      ]
    };
  }

  /*
   * Filtro "Com O.S.": só atendimentos cujo CONTATO tem uma O.S. em andamento.
   *
   * Pelo contato e não pelo ticket, pela mesma razão do chip do card: a O.S. do
   * balcão nasce sem ticket e amarrada ao contato depois. E "em andamento" é
   * `STATUS_QUE_ENCERRAM`, a régua única — a lista de status entra no SQL
   * cru, então ela vem de uma constante do código, nunca de quem chamou.
   *
   * Subconsulta, como o filtro de etiqueta: trazer os ids para o Node e
   * montar um `IN (...)` custaria a lista inteira de O.S. por clique. O
   * `companyId` é o do token (número, conferido antes de entrar na string) e
   * o `IS NOT NULL` existe porque `x IN (NULL, ...)` nunca é verdadeiro — e a
   * O.S. sem contato é o caso comum do balcão.
   *
   * `Op.and`, como os outros filtros da faixa, para RESTRINGIR o recorte base
   * em vez de substituí-lo.
   */
  if (comOs === "true" && Number.isInteger(Number(companyId))) {
    const encerrados = STATUS_QUE_ENCERRAM.map(s => `'${s}'`).join(", ");
    whereCondition = {
      ...whereCondition,
      [Op.and]: [
        ...((whereCondition as any)[Op.and] || []),
        literal(
          `"Ticket"."contactId" IN (SELECT "contactId" FROM "ServiceOrders" WHERE "companyId" = ${Number(
            companyId
          )} AND "contactId" IS NOT NULL AND "status" NOT IN (${encerrados}))`
        )
      ]
    };
  }

  /*
   * Filtro "Janela": aberta · acabando · fechada. A régua e o porquê estão em
   * `helpers/filtroDeJanela`. `Op.and`, como os outros filtros da faixa, para
   * RESTRINGIR o recorte base em vez de substituí-lo.
   */
  const sqlDaJanela = condicaoDeJanela(janela, companyId);
  if (sqlDaJanela) {
    whereCondition = {
      ...whereCondition,
      [Op.and]: [...((whereCondition as any)[Op.and] || []), literal(sqlDaJanela)]
    };
  }

  // Filtro de grupos (aba "Grupos" x abas normais). Aplicado por último para
  // não ser descartado pelos blocos acima que reatribuem whereCondition.
  //  - "true":  só tickets de grupo
  //  - "false": exclui grupos (isGroup false ou null)
  if (isGroup === "true") {
    whereCondition = { ...whereCondition, isGroup: true };
  } else if (isGroup === "false") {
    whereCondition = { ...whereCondition, isGroup: { [Op.not]: true } };
  }

  const limit = 40;
  const offset = limit * (+pageNumber - 1);

  whereCondition = {
    ...whereCondition,
    companyId
  };

  const { count, rows: tickets } = await Ticket.findAndCountAll({
    where: whereCondition,
    include: includeCondition,
    distinct: true,
    limit,
    offset,
    /*
     * Buscando, os atendimentos do CONTATO vêm primeiro.
     *
     * Sem isto a ordem é só `updatedAt DESC`, e o corpo de mensagem casa muito
     * mais que o nome — 222 contra 64 no mesmo teste. O resultado é o contato
     * procurado soterrado: buscando "maria", o primeiro card era "Marinheira
     * Das Águas" e "🧿🧜🧿" aparecia antes de metade das Marias.
     *
     * Os ids vêm do banco, são inteiros, e a lista só entra na expressão quando
     * não está vazia — `IN ()` é erro de sintaxe. Mesma garantia do `toIds()`
     * dos Relatórios.
     */
    order: idsDeContatoDaBusca.length
      ? [
          [
            literal(
              `CASE WHEN "Ticket"."contactId" IN (${idsDeContatoDaBusca.join(
                ","
              )}) THEN 0 ELSE 1 END`
            ),
            "ASC"
          ],
          ["updatedAt", "DESC"]
        ]
      : [["updatedAt", "DESC"]],
    subQuery: false
  });

  /*
   * As etiquetas vêm numa consulta À PARTE, e isso não é organização de
   * código: é o que faz a paginação devolver 40 atendimentos.
   *
   * `tags` é um `belongsToMany`, e com `subQuery: false` o `limit` cai sobre
   * as LINHAS DO JOIN — não sobre os atendimentos. Na IBTECH são 2,35
   * etiquetas por atendimento, então as 40 linhas viravam **13 cards**. Pior:
   * o `hasMore` compara o offset (que anda de 40 em 40) com o que chegou (13),
   * então na quarta página `127 > 120 + 12` dá falso e **a lista se declara
   * completa**. Medido na produção em 2026-08-26: um atendente com 127
   * atendimentos abertos conseguia rolar até **46**, e os outros 81 não
   * existiam para a tela — sem erro em lugar nenhum, e com o rodapé dizendo
   * que acabou.
   *
   * Os outros includes são `belongsTo` (contato, fila, atendente, conexão):
   * uma linha por atendimento, não multiplicam nada. Só as etiquetas
   * multiplicavam.
   *
   * É o mesmo caminho que o Kanban já usa para o anúncio de origem e para o
   * próximo agendamento: um `findAll` por `ticketIds` e `setDataValue`. São
   * duas consultas por página, sobre no máximo 40 ids.
   *
   * O FILTRO por etiqueta não passava por aqui — ele já era um `TicketTag`
   * separado que empilha ids no `where` — e o `count` também não muda: o
   * `distinct: true` já contava atendimentos, e não linhas. Era só a PÁGINA
   * que vinha curta.
   */
  const ids = tickets.map(t => t.id);

  if (ids.length > 0) {
    const vinculos = await TicketTag.findAll({
      where: { ticketId: { [Op.in]: ids } },
      attributes: ["ticketId", "tagId"]
    });

    const tagIds = [...new Set(vinculos.map(v => v.tagId))];

    const etiquetas = tagIds.length
      ? await Tag.findAll({
          where: { id: { [Op.in]: tagIds } },
          attributes: ["id", "name", "color"]
        })
      : [];

    const porId = new Map(etiquetas.map(t => [t.id, t]));
    const porTicket = new Map<number, any[]>();

    vinculos.forEach(v => {
      const etiqueta = porId.get(v.tagId);
      if (!etiqueta) return;
      const lista = porTicket.get(v.ticketId) || [];
      lista.push(etiqueta);
      porTicket.set(v.ticketId, lista);
    });

    tickets.forEach(t => t.setDataValue("tags", porTicket.get(t.id) || []));
  }

  /*
   * A base da janela de 24h — a última mensagem do CLIENTE — para o card poder
   * mostrar em que pé ela está sem ninguém precisar abrir a conversa.
   *
   * Em LOTE, e só para quem tem janela. O `ShowTicketFromUUIDService` faz um
   * `findOne` por ticket, o que é certo para UM atendimento e aqui seriam 40
   * consultas por página. É o mesmo agrupamento que o Painel Ao Vivo já usa, e
   * o `companyId` entra no `where` de propósito: ele é a primeira coluna do
   * índice `idx_ms_company_id_ticket_id`.
   */
  const idsComJanela = tickets
    .filter(t => canalTemJanela((t as any).whatsapp?.channel))
    .map(t => t.id);

  if (idsComJanela.length > 0) {
    const linhas: any[] = await Message.findAll({
      where: {
        companyId,
        ticketId: { [Op.in]: idsComJanela },
        fromMe: false
      },
      attributes: ["ticketId", [fn("MAX", col("createdAt")), "ultima"]],
      group: ["ticketId"],
      raw: true
    });

    const ultimaPorTicket = new Map<number, Date>();
    linhas.forEach(linha =>
      ultimaPorTicket.set(Number(linha.ticketId), linha.ultima)
    );

    // O cast é o mesmo do `ShowTicketFromUUIDService`: `lastInboundAt` não é
    // coluna do model, é um campo de RESPOSTA calculado — como o `jaExistia`
    // do botão Novo e o resumo do anúncio no card do Kanban.
    tickets.forEach(t =>
      (t as any).setDataValue(
        "lastInboundAt",
        entradaQueAbreJanela(
          ultimaPorTicket.get(t.id) || null,
          (t as any).whatsapp?.createdAt
        )
      )
    );
  }

  /*
   * A O.S. em andamento do cliente, para o card dizer "este lead tem O.S."
   * sem ninguém abrir a gaveta do contato. Pedido do Fabio em 2026-09-18, a
   * partir de outro CRM.
   *
   * Mesmo caminho das etiquetas e da janela de 24h logo acima: uma consulta
   * em LOTE pelos contatos da página e `setDataValue`. O reducer da tela
   * MESCLA o ticket que chega por socket em vez de substituí-lo, então o campo
   * sobrevive à próxima mensagem — a mesma razão de as etiquetas
   * sobreviverem.
   */
  const idsDeContato = tickets.map(t => t.contactId).filter(Boolean);
  if (idsDeContato.length > 0) {
    const osPorContato = await OsEmAndamentoPorContatoService(
      companyId,
      idsDeContato
    );
    tickets.forEach(t =>
      (t as any).setDataValue(
        "serviceOrder",
        osPorContato.get(t.contactId) || null
      )
    );
  }

  /*
   * A mensagem que a busca achou, como na busca do WhatsApp: o card mostra o
   * trecho dela no lugar da última mensagem, e clicar abre a conversa já
   * nela. A mais recente que casa, uma consulta pequena por card achado pelo
   * corpo (no máximo 40, pelo índice `(companyId, ticketId)`) — um `include`
   * aqui é o que já pulava atendimentos na paginação.
   */
  const condicaoDaMensagem = idsDaBuscaPeloCorpo.size
    ? condicaoDeMensagem(searchParam)
    : null;
  if (condicaoDaMensagem) {
    await Promise.all(
      tickets
        .filter(t => idsDaBuscaPeloCorpo.has(t.id))
        .map(async t => {
          const achada = await Message.findOne({
            where: { companyId, ticketId: t.id, ...condicaoDaMensagem },
            attributes: ["id", "body", "transcription", "fromMe", "createdAt"],
            order: [["createdAt", "DESC"]]
          });
          if (!achada) return;
          (t as any).setDataValue("mensagemAchada", {
            id: achada.id,
            fromMe: !!achada.fromMe,
            createdAt: achada.createdAt,
            trecho: trechoDaMensagemAchada(
              achada.body,
              (achada as any).transcription,
              searchParam
            )
          });
        })
    );
  }

  /*
   * Em quais destes a pessoa é PARTICIPANTE (2026-12-04): o card mostra
   * "Participando", e é por isso que o técnico distingue a conversa para a
   * qual foi chamado das que são dele. Uma consulta pelos ids da página.
   */
  if (tickets.length && userId) {
    try {
      const participa = await ticketsEmQueParticipa(
        Number(userId),
        tickets.map(t => t.id)
      );
      tickets.forEach(t =>
        (t as any).setDataValue("participando", participa.has(t.id))
      );
    } catch (err) {
      // Só o selo: a lista continua valendo sem ele.
    }
  }

  const hasMore = count > offset + tickets.length;

  return {
    tickets,
    count,
    hasMore
  };
};

export default ListTicketsService;