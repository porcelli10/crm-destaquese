import React, {
  useState,
  useEffect,
  useReducer,
  useContext,
  useCallback,
  useMemo,
  useRef,
} from "react";

import { makeStyles } from "@material-ui/core/styles";
import List from "@material-ui/core/List";
import Paper from "@material-ui/core/Paper";

import TicketListItem from "../TicketListItemCustom";
import TicketsListSkeleton from "../TicketsListSkeleton";

import useTickets from "../../hooks/useTickets";
import { buscarOsEmAndamento } from "../../helpers/osDoContato";
import { i18n } from "../../translate/i18n";
import { AuthContext } from "../../context/Auth/AuthContext";
import { SocketContext } from "../../context/Socket/SocketContext";

const useStyles = makeStyles((theme) => ({
  ticketsListWrapper: {
    position: "relative",
    display: "flex",
    height: "100%",
    flexDirection: "column",
    overflow: "hidden",
    borderTopRightRadius: 0,
    borderBottomRightRadius: 0,
  },

  ticketsList: {
    flex: 1,
    maxHeight: "100%",
    overflowY: "auto",
    ...theme.scrollbarStyles,
    borderTop: `2px solid ${theme.palette.divider}`,
  },

  ticketsListHeader: {
    // Era azul-ardósia sobre branco, os dois cravados: no escuro virava uma
    // faixa branca no topo da lista de atendimentos.
    color: theme.palette.tintaSuave,
    zIndex: 2,
    backgroundColor: theme.palette.superficie,
    borderBottom: `1px solid ${theme.palette.divider}`,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
  },

  ticketsCount: {
    fontWeight: "normal",
    color: "rgb(104, 121, 146)",
    marginLeft: "8px",
    fontSize: "14px",
  },

  noTicketsText: {
    textAlign: "center",
    color: "rgb(104, 121, 146)",
    fontSize: "14px",
    lineHeight: "1.4",
  },

  noTicketsTitle: {
    textAlign: "center",
    fontSize: "16px",
    fontWeight: "600",
    margin: "0px",
  },

  noTicketsDiv: {
    display: "flex",
    height: "100px",
    margin: 40,
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
  },
}));

/*
 * O estado tem DUAS partes, e a segunda existe por causa do badge da aba.
 *
 * `lista` é o que está montado na tela — uma página de 40, não o total. O
 * número da aba é o `count` do servidor (ver o comentário do `updateCount`
 * lá embaixo), e ele só muda quando há uma nova consulta. Numa empresa com
 * mais de uma página — 14 das 19 têm mais de 40 atendimentos em aberto,
 * medido em 2026-08-28 — finalizar um atendimento tirava o card da lista e
 * **deixava o número parado**, que é o "as colunas não atualizam sozinhas".
 *
 * `ajuste` é o que o SOCKET somou ou subtraiu desde a última consulta: +1
 * quando um atendimento entra nesta aba, −1 quando sai. O badge passa a ser
 * `count + ajuste`, e a próxima consulta zera o ajuste porque o `count` que
 * vem com ela já conta tudo.
 */
/*
 * FUNÇÃO, e não uma constante compartilhada: os ramos abaixo alteram `lista`
 * no lugar (`push`, `splice`, `unshift`), como sempre fizeram. Um objeto
 * único seria mutado pela primeira carga — e as TRÊS listas montadas ao mesmo
 * tempo (FixIA, Suporte e Equipe) dividiriam o mesmo array.
 */
const estadoInicial = () => ({ lista: [], ajuste: 0 });

const reducer = (state, action) => {
  const { lista, ajuste } = state;

  if (action.type === "LOAD_TICKETS") {
    const newTickets = action.payload;

    newTickets.forEach((ticket) => {
      const ticketIndex = lista.findIndex((t) => t.id === ticket.id);
      if (ticketIndex !== -1) {
        // Mantém a posição: a ordem é a do servidor (mais recentes primeiro).
        // Subir quem tem não lida embaralhava a lista.
        lista[ticketIndex] = ticket;
      } else {
        lista.push(ticket);
      }
    });

    // A consulta é a verdade do servidor, e o `count` que a acompanha também:
    // o que o socket tinha somado até aqui já está contado nele.
    return { lista: [...lista], ajuste: 0 };
  }

  /*
   * A página 1 fresca do servidor SUBSTITUI a lista. Ela pode ter sido pintada
   * antes com a cópia guardada (`useTickets`), e mesclar deixaria na aba um
   * atendimento que saiu dela enquanto a tela estava fechada.
   */
  if (action.type === "REPLACE_TICKETS") {
    return { lista: [...action.payload], ajuste: 0 };
  }

  if (action.type === "RESET_UNREAD") {
    const ticketId = action.payload;

    const ticketIndex = lista.findIndex((t) => t.id === ticketId);
    if (ticketIndex !== -1) {
      lista[ticketIndex].unreadMessages = 0;
    }

    return { lista: [...lista], ajuste };
  }

  /*
   * MESCLA, nunca substitui — nos dois reducers abaixo.
   *
   * O ticket que chega pelo socket vem do model cru, e o card mostra coisas que
   * NÃO são colunas: as etiquetas e o `lastInboundAt` da janela de 24h saem de
   * consultas à parte no `ListTicketsService`, por `setDataValue`.
   * Substituindo, a primeira mensagem que chegasse apagava as duas do card —
   * e elas só voltavam no recarregamento da lista.
   *
   * É o mesmo defeito que a lista de MENSAGENS tinha, e pela mesma razão: um
   * reducer que confia no payload ser completo quando ele nunca é.
   */
  if (action.type === "UPDATE_TICKET") {
    const ticket = action.payload;

    const ticketIndex = lista.findIndex((t) => t.id === ticket.id);
    if (ticketIndex !== -1) {
      const anterior = lista[ticketIndex];
      const mesclado = { ...anterior, ...ticket };
      lista[ticketIndex] = mesclado;
      // Atividade mais nova que a que a lista tinha: sobe para o topo, como o
      // servidor ordenaria (updatedAt DESC).
      if (
        ticket.updatedAt &&
        new Date(ticket.updatedAt) > new Date(anterior.updatedAt || 0)
      ) {
        lista.unshift(lista.splice(ticketIndex, 1)[0]);
      }
      return { lista: [...lista], ajuste };
    }

    lista.unshift(ticket);
    return { lista: [...lista], ajuste: ajuste + 1 };
  }

  if (action.type === "UPDATE_TICKET_UNREAD_MESSAGES") {
    const ticket = action.payload;

    const ticketIndex = lista.findIndex((t) => t.id === ticket.id);
    if (ticketIndex !== -1) {
      lista[ticketIndex] = { ...lista[ticketIndex], ...ticket };
      lista.unshift(lista.splice(ticketIndex, 1)[0]);
      return { lista: [...lista], ajuste };
    }

    lista.unshift(ticket);
    return { lista: [...lista], ajuste: ajuste + 1 };
  }

  if (action.type === "UPDATE_TICKET_CONTACT") {
    const contact = action.payload;
    const ticketIndex = lista.findIndex((t) => t.contactId === contact.id);
    if (ticketIndex !== -1) {
      lista[ticketIndex].contact = contact;
    }
    return { lista: [...lista], ajuste };
  }

  /*
   * A O.S. do contato mudou (criada, editada, encerrada). O chip do card lê
   * `ticket.serviceOrder`, que o servidor pendura na listagem; quando a O.S.
   * muda depois, é por aqui que o chip acompanha sem F5. Vale para TODOS os
   * cards daquele contato — o mesmo cliente pode ter atendimento em duas
   * conexões (Ritech: Varejo e Atacado), e a O.S. é dele, não do número.
   *
   * `remover` é a aba "Com O.S.": sem O.S. em andamento o card deixa de
   * pertencer a ela, e sai — com o desconto no badge, como no DELETE_TICKET.
   */
  if (action.type === "UPDATE_OS_DO_CONTATO") {
    const { contactId, serviceOrder, remover } = action.payload;
    let saidos = 0;
    const nova = lista.filter((t) => {
      if (t.contactId !== contactId) return true;
      if (remover && !serviceOrder) {
        saidos += 1;
        return false;
      }
      t.serviceOrder = serviceOrder;
      return true;
    });
    if (saidos === 0 && nova.length === lista.length) {
      return { lista: [...lista], ajuste };
    }
    return { lista: nova, ajuste: ajuste - saidos };
  }

  if (action.type === "DELETE_TICKET") {
    const ticketId = action.payload;
    const ticketIndex = lista.findIndex((t) => t.id === ticketId);

    // Não estava montado: nada a remover e nada a descontar. O contador é do
    // servidor, e descontar aqui inventaria uma saída que a lista não viu.
    if (ticketIndex === -1) return state;

    lista.splice(ticketIndex, 1);
    return { lista: [...lista], ajuste: ajuste - 1 };
  }

  if (action.type === "RESET") {
    return estadoInicial();
  }

  return state;
};

const TicketsListCustom = (props) => {
  const {
    status,
    searchParam,
    tags,
    anyTags,
    excludeTags,
    users,
    whatsapps,
    showAll,
    selectedQueueIds,
    updateCount,
    style,
    isGroup,
    onlyUnread,
    comOs,
    janela,
  } = props;
  const classes = useStyles();
  const [pageNumber, setPageNumber] = useState(1);
  // Sobe a cada reconexão do socket — ver o `onReconnect` lá embaixo.
  const [recarga, setRecarga] = useState(0);
  const [{ lista: ticketsList, ajuste }, dispatch] = useReducer(
    reducer,
    null,
    estadoInicial
  );
  const { user } = useContext(AuthContext);

  const socketManager = useContext(SocketContext);

  /*
   * A lista montada, lida de dentro dos handlers de socket. Eles são
   * registrados uma vez por conjunto de filtros e fechariam sobre a lista
   * daquele render; a ref é o que os deixa perguntar "este contato está
   * montado aqui?" sem reassinar o socket a cada ticket que chega.
   */
  const buscaRef = useRef(searchParam);
  buscaRef.current = searchParam;
  const listaRef = useRef(ticketsList);
  useEffect(() => {
    listaRef.current = ticketsList;
  }, [ticketsList]);

  useEffect(() => {
    dispatch({ type: "RESET" });
    setPageNumber(1);
  }, [
    status,
    searchParam,
    dispatch,
    showAll,
    tags,
    anyTags,
    excludeTags,
    users,
    whatsapps,
    selectedQueueIds,
    isGroup,
    comOs,
    janela,
  ]);

  const { tickets, count, hasMore, loading, fresca } = useTickets({
    pageNumber,
    searchParam,
    status,
    showAll,
    tags: JSON.stringify(tags),
    anyTags: JSON.stringify(anyTags),
    excludeTags: JSON.stringify(excludeTags),
    users: JSON.stringify(users),
    whatsapps: JSON.stringify(whatsapps),
    queueIds: JSON.stringify(selectedQueueIds),
    isGroup,
    comOs,
    janela,
    recarga,
  });

  /*
   * A fila do ticket bate com o filtro desta tela?
   *
   * **Ticket SEM fila é visível para todo mundo**, e é isso que faltava. Havia
   * três regras diferentes sobre isso no mesmo arquivo: esta (que descartava),
   * o `shouldUpdateTicket` (que aceitava) e a de mensagem nova (que também
   * descartava). Agora é uma só.
   *
   * O que a versão antiga fazia: para `profile === "user"` ela mantinha apenas
   * o ticket cujo `queueId` estivesse nas filas do usuário. `queueId` nulo
   * nunca está numa lista de ids, então **a lista inteira era jogada fora**
   * depois de chegar do servidor. Na IBTECH, onde nenhum atendimento tem fila
   * e os atendentes não têm fila nenhuma, o backend mandava 586 conversas e a
   * tela mostrava zero — e só para quem não é admin, porque o admin caía no
   * `else`.
   *
   * Quem decide o que o atendente pode ver é o BACKEND, que já filtra por
   * `queueId IN (as filas enviadas) OR queueId IS NULL` e por `userId`. Isto
   * aqui é só o filtro visível da tela (o seletor de filas).
   */
  const pertenceAoFiltroDeFila = useCallback(
    (ticket) =>
      !ticket?.queueId || selectedQueueIds.indexOf(ticket.queueId) > -1,
    [selectedQueueIds]
  );

  /*
   * A conexão do ticket bate com o filtro desta tela?
   *
   * O servidor já filtra na consulta; isto vale para o que chega por SOCKET.
   * Sem ele, um atendimento da outra conexão entraria na lista em tempo real e
   * ficaria lá até o F5 — e na Ritech, que atende Varejo e Atacado no mesmo
   * painel, é exatamente o que o filtro existe para evitar.
   *
   * Sem nada escolhido, não filtra. Escolhida ao menos uma, é ESTRITO:
   * atendimento sem conexão não é da conexão marcada. É de propósito que não
   * copie a regra do filtro de fila logo acima, onde "sem fila" aparece
   * sempre — lá o nulo é o caso normal e o estrito esvaziaria a tela.
   */
  const pertenceAoFiltroDeConexao = useCallback(
    (ticket) =>
      !Array.isArray(whatsapps) ||
      whatsapps.length === 0 ||
      whatsapps.includes(ticket?.whatsappId),
    [whatsapps]
  );

  useEffect(() => {
    dispatch({
      type: fresca && pageNumber === 1 ? "REPLACE_TICKETS" : "LOAD_TICKETS",
      payload: tickets.filter(pertenceAoFiltroDeFila),
    });
    // SÓ `tickets`: com `status` e `searchParam` aqui, trocar a busca rodava
    // este efeito logo depois do RESET, ainda com o resultado ANTIGO do hook —
    // buscar "joão" e depois "maria" deixava os de joão no topo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tickets, pertenceAoFiltroDeFila]);

  useEffect(() => {
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);

    // O socket caiu e voltou: o que mudou nesse intervalo não chega mais por
    // evento. Recomeça a lista do topo, como numa troca de filtro.
    socket.onReconnect(() => {
      dispatch({ type: "RESET" });
      setPageNumber(1);
      setRecarga((n) => n + 1);
    });

    // Respeita o filtro de grupo da aba: "true" só grupos, "false" só não-grupos.
    const matchesGroupFilter = (ticket) => {
      if (isGroup === "true") return ticket.isGroup === true;
      if (isGroup === "false") return !ticket.isGroup;
      return true;
    };

    /*
     * Respeita os filtros de tag da aba.
     *
     * Aguardando e Suporte são as DUAS listas com status "pending", separadas
     * apenas pelo filtro do servidor. Sem esta checagem, o evento de socket
     * fazia as duas adicionarem o mesmo ticket (o reducer faz `unshift` quando
     * não encontra), e ele aparecia nos dois lugares.
     *
     * `tags` inclui (todas); `anyTags` inclui (qualquer uma — o seletor da
     * faixa); `excludeTags` exclui. A mesma régua do servidor, senão um
     * atendimento entraria pelo socket e sumiria no F5. Depende do ticket vir
     * com as tags, o que o SyncTagsService garante.
     */
    const matchesTagFilter = (ticket) => {
      const ids = (ticket.tags || []).map((t) => t.id);

      if (Array.isArray(tags) && tags.length > 0) {
        if (!tags.every((id) => ids.includes(id))) return false;
      }
      if (Array.isArray(anyTags) && anyTags.length > 0) {
        if (!anyTags.some((id) => ids.includes(id))) return false;
      }
      if (Array.isArray(excludeTags) && excludeTags.length > 0) {
        if (excludeTags.some((id) => ids.includes(id))) return false;
      }
      return true;
    };

    // Participante (2026-12-04): o atendimento é de outro dono, mas a pessoa
    // foi chamada para ele — a lista já o trouxe marcado `participando`, e o
    // tempo real não pode descartá-lo.
    const participaDoTicket = (ticket) =>
      !!listaRef.current.find((t) => t.id === ticket.id && t.participando);

    const shouldUpdateTicket = (ticket) =>
      (!ticket.userId ||
        ticket.userId === user?.id ||
        showAll ||
        participaDoTicket(ticket)) &&
      pertenceAoFiltroDeFila(ticket) &&
      pertenceAoFiltroDeConexao(ticket) &&
      matchesGroupFilter(ticket) &&
      matchesTagFilter(ticket);

    const notBelongsToUserQueues = (ticket) =>
      ticket.queueId && selectedQueueIds.indexOf(ticket.queueId) === -1;

    /*
     * O ticket que chega pelo socket vem do model cru — sem o `serviceOrder`
     * que a listagem pendura. Para um card que JÁ está montado isso não
     * importa: o reducer mescla e o chip fica. Para um card NOVO importa duas
     * vezes: ele entraria sem chip, e na aba "Com O.S." entraria sem ter como
     * saber se pertence a ela. Daí a pergunta ao servidor antes de montar —
     * uma requisição por ticket novo, só nesta aba, e O.S. é coisa de dezenas
     * por empresa.
     */
    const filtrandoPorOs = comOs === "true";
    const filtrandoPorJanela = !!janela;
    const despachar = (type, ticket) => {
      const jaMontado = listaRef.current.some((t) => t.id === ticket.id);
      // Com filtro de janela, só o que já está montado é atualizado: o ticket
      // que chega pelo socket não traz a última mensagem do cliente, então não
      // há como saber se ele pertence ao recorte. O novo entra no próximo
      // carregamento — e o estado da janela muda com o relógio de qualquer jeito.
      if (filtrandoPorJanela && !jaMontado) return;
      if (!filtrandoPorOs || jaMontado) {
        dispatch({ type, payload: ticket });
        return;
      }
      buscarOsEmAndamento(ticket.contactId)
        .then((serviceOrder) => {
          if (!serviceOrder) return;
          dispatch({ type, payload: { ...ticket, serviceOrder } });
        })
        .catch(() => {});
    };

    socket.on("ready", () => {
      if (status) {
        socket.emit("joinTickets", status);
      } else {
        socket.emit("joinNotification");
      }
    });

    socket.on(`company-${companyId}-ticket`, (data) => {
      // A importação do histórico avisa com um `reload` por lote, sem ticket:
      // recarrega do topo, como na reconexão (antes só o F5 mostrava).
      if (data?.action === "reload") {
        dispatch({ type: "RESET" });
        setPageNumber(1);
        setRecarga((n) => n + 1);
        return;
      }
      
      if (data.action === "updateUnread") {
        dispatch({
          type: "RESET_UNREAD",
          payload: data.ticketId,
        });
      }

      if (data.action === "update" && shouldUpdateTicket(data.ticket) && data.ticket.status === status) {
        despachar("UPDATE_TICKET", data.ticket);
      }

      /*
       * Mudou de status: SAI desta aba, sem depender do "delete".
       *
       * O caminho normal é o `delete` logo abaixo, que o backend manda para as
       * salas do status ANTIGO. Só que quem não é admin entra nessas salas
       * pelas FILAS — e nesta operação praticamente nenhum atendimento tem
       * fila (2.209 de 2.209 em aberto, medido em 2026-08-19). Para ele, o
       * `delete` de um atendimento sem dono não chega a lugar nenhum, e o card
       * ficava parado na Equipe depois de finalizado. O `update` chega: ele
       * sai também para a sala do próprio usuário e para a do ticket.
       *
       * Remover aqui é seguro por construção — o payload está DIZENDO que o
       * atendimento agora é de outro status — e é barato: ticket que não está
       * montado sai de graça, o reducer não acha e devolve o mesmo estado.
       *
       * `status` indefinido é a aba de Busca, que mistura os status de
       * propósito e não tem de onde sair.
       */
      if (
        data.action === "update" &&
        status &&
        data.ticket?.status !== status
      ) {
        dispatch({ type: "DELETE_TICKET", payload: data.ticket.id });
      }

      if (data.action === "update" && notBelongsToUserQueues(data.ticket)) {
        dispatch({ type: "DELETE_TICKET", payload: data.ticket.id });
      }

      // Deixou de casar com o filtro de tag desta aba: precisa SAIR daqui.
      // É o caminho de volta do caso acima — sem isto, um ticket que recebe a
      // tag Suporte apareceria em Suporte e continuaria parado em Aguardando.
      if (
        data.action === "update" &&
        data.ticket?.status === status &&
        !matchesTagFilter(data.ticket)
      ) {
        dispatch({ type: "DELETE_TICKET", payload: data.ticket.id });
      }

      if (data.action === "delete") {
        dispatch({ type: "DELETE_TICKET", payload: data.ticketId });
      }
    });

    socket.on(`company-${companyId}-appMessage`, (data) => {
      /*
       * Era aqui a terceira regra: para `profile === "user"`, descartava
       * explicitamente o ticket cuja `queue` fosse nula — ou seja, mensagem
       * nova em atendimento sem fila nunca atualizava o card do atendente,
       * mesmo com a lista carregada. Agora vale a mesma regra do resto.
       */
      if (!pertenceAoFiltroDeFila(data.ticket)) return;
      if (!pertenceAoFiltroDeConexao(data.ticket)) return;

      // Resultado de BUSCA não ganha atendimento novo por mensagem: a aba de
      // busca não tem status, e qualquer mensagem da empresa entrava no topo
      // do resultado sem ter nada a ver com o termo. Quem já está na lista
      // segue atualizando.
      if (
        buscaRef.current &&
        !listaRef.current.some((t) => t.id === data.ticket.id)
      ) {
        return;
      }

      if (data.action === "create" && shouldUpdateTicket(data.ticket) && ( status === undefined || data.ticket.status === status)) {
        /*
         * Mensagem do CLIENTE reinicia a janela de 24h, e é esta a única
         * chance de saber disso sem consultar o servidor: o `lastInboundAt`
         * não é coluna do ticket, e o payload do socket não o traz.
         *
         * Derivar aqui evita que cada um dos 40 cards da lista assine o socket
         * por conta própria para descobrir a mesma coisa.
         */
        despachar(
          "UPDATE_TICKET_UNREAD_MESSAGES",
          data.message?.fromMe === false && data.message?.createdAt
            ? { ...data.ticket, lastInboundAt: data.message.createdAt }
            : data.ticket
        );
      }
    });

    socket.on(`company-${companyId}-contact`, (data) => {
      if (data.action === "update") {
        dispatch({
          type: "UPDATE_TICKET_CONTACT",
          payload: data.contact,
        });
      }
    });

    /*
     * A O.S. mudou: o chip do card acompanha sem F5.
     *
     * O evento traz o registro inteiro, mas ele sozinho não responde o que o
     * card pergunta — "qual é a O.S. em andamento deste contato AGORA?". A
     * que acabou de ser concluída pode não ser a única, e a que acabou de
     * nascer pode ser a segunda. Perguntar ao servidor é a única forma de não
     * reescrever aqui a régua de "em andamento"; custa uma requisição por
     * evento, e só quando o contato está montado nesta lista.
     *
     * No `delete` o registro vem só com o id: sem `contactId` não há como
     * saber de quem era, e a lista fica como está até a próxima consulta.
     */
    socket.on(`company-${companyId}-serviceOrder`, (data) => {
      const contactId = data?.record?.contactId;
      if (!contactId) return;
      const montado = listaRef.current.some((t) => t.contactId === contactId);
      if (!montado) return;
      buscarOsEmAndamento(contactId)
        .then((serviceOrder) =>
          dispatch({
            type: "UPDATE_OS_DO_CONTATO",
            payload: { contactId, serviceOrder, remover: filtrandoPorOs },
          })
        )
        .catch(() => {});
    });

    return () => {
      socket.disconnect();
    };
  }, [
    status,
    showAll,
    user,
    selectedQueueIds,
    tags,
    anyTags,
    excludeTags,
    users,
    socketManager,
    isGroup,
    comOs,
    janela,
    pertenceAoFiltroDeFila,
    pertenceAoFiltroDeConexao,
  ]);

  /*
   * "Só não lidos": recorte do que já está carregado, sem tocar no reducer nem
   * na consulta do servidor. Os não lidos sobem para o topo (o reducer dá
   * `unshift` neles) e o servidor ordena por atividade, então eles caem nas
   * primeiras páginas — não há paginação automática por trás do filtro.
   */
  const displayedTickets = useMemo(
    () =>
      onlyUnread
        ? ticketsList.filter((t) => t.unreadMessages > 0)
        : ticketsList,
    [ticketsList, onlyUnread]
  );

  /*
   * O número da aba é o TOTAL do servidor, não o que a tela montou.
   *
   * Ele era `displayedTickets.length` — o tamanho da lista carregada. Como o
   * servidor manda 40 por página, a aba Equipe da IBTECH mostrava **46** (a
   * primeira página mais o que chegou por socket) para um atendente com
   * **127** atendimentos abertos, enquanto o painel Ao vivo — que conta o
   * todo — dizia 127. Dois números para a mesma pergunta, e o menor parecia o
   * certo por estar ao lado da lista. Medido na produção em 2026-08-26.
   *
   * O total já vinha na resposta (`count`) e era descartado pelo `useTickets`.
   *
   * **Enquanto há mais páginas vale o `count`; quando não há, vale o tamanho
   * da lista.** Sem página seguinte os dois são o mesmo número, com a
   * diferença de que a lista reage na hora ao socket: aceitar um atendimento
   * tira o card de FixIA e o badge acompanha, sem esperar outra requisição.
   * Com página pendente essa reação não existe — perder um de 127 não muda a
   * leitura, e contar uma página só mudava.
   *
   * "Só não lidos" é recorte local, feito na tela sobre o que já está
   * carregado (ver o `displayedTickets` acima): ali o total do servidor não
   * descreve o que se vê, e vale o tamanho do recorte.
   *
   * **E o `count` sozinho ficava parado.** Ele é a fotografia da última
   * consulta: finalizar um atendimento tirava o card da lista e o número ao
   * lado de "Equipe" não se mexia — em 14 das 19 empresas, que são as que têm
   * mais de uma página em aberto. O `ajuste` do reducer é o que o socket
   * somou ou subtraiu desde aquela consulta, e é ele que faz o badge
   * acompanhar. Piso em zero: o ajuste descreve o que a TELA viu sair, e a
   * consulta seguinte é quem reconcilia.
   */
  useEffect(() => {
    if (typeof updateCount !== "function") return;
    const total =
      onlyUnread || !hasMore
        ? displayedTickets.length
        : Math.max(0, count + ajuste);
    updateCount(total);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayedTickets, count, hasMore, onlyUnread, ajuste]);

  const loadMore = () => {
    setPageNumber((prevState) => prevState + 1);
  };

  const handleScroll = (e) => {
    if (!hasMore || loading) return;

    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;

    if (scrollHeight - (scrollTop + 100) < clientHeight) {
      loadMore();
    }
  };

  return (
    <Paper className={classes.ticketsListWrapper} style={style}>
      <Paper
        square
        name="closed"
        elevation={0}
        className={classes.ticketsList}
        onScroll={handleScroll}
      >
        <List style={{ paddingTop: 0 }}>
          {displayedTickets.length === 0 && !loading ? (
            <div className={classes.noTicketsDiv}>
              <span className={classes.noTicketsTitle}>
                {onlyUnread
                  ? i18n.t("ticketsList.noUnreadTitle")
                  : i18n.t("ticketsList.noTicketsTitle")}
              </span>
              <p className={classes.noTicketsText}>
                {onlyUnread
                  ? i18n.t("ticketsList.noUnreadMessage")
                  : i18n.t("ticketsList.noTicketsMessage")}
              </p>
            </div>
          ) : (
            <>
              {displayedTickets.map((ticket) => (
                <TicketListItem
                  ticket={ticket}
                  key={ticket.id}
                  termoDaBusca={searchParam}
                />
              ))}
            </>
          )}
          {loading && <TicketsListSkeleton />}
        </List>
      </Paper>
    </Paper>
  );
};

export default TicketsListCustom;
