import React, { useState, useEffect, useContext } from "react";
import { useParams, useHistory } from "react-router-dom";

import { toast } from "react-toastify";
import clsx from "clsx";

import { Paper, makeStyles } from "@material-ui/core";

import ContactDrawer from "../ContactDrawer";
import MessageInput from "../MessageInputCustom/";
import TicketHeader from "../TicketHeader";
import TicketInfo from "../TicketInfo";
import TicketActionButtons from "../TicketActionButtonsCustom";
import MessagesList from "../MessagesList";
import ConversationWindow from "../ConversationWindow";
import ConversationSearch from "../ConversationSearch";
import TicketContextPanel from "../TicketContextPanel";
import api from "../../services/api";
import { ReplyMessageProvider } from "../../context/ReplyingMessage/ReplyingMessageContext";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";
import { TagsContainer } from "../TagsContainer";
import { SocketContext } from "../../context/Socket/SocketContext";
import { TicketsContext } from "../../context/Tickets/TicketsContext";
import { i18n } from "../../translate/i18n";

const drawerWidth = 320;

const useStyles = makeStyles((theme) => ({
  root: {
    display: "flex",
    height: "100%",
    position: "relative",
    overflow: "hidden",
  },

  /*
   * LINHA, não coluna: dentro dele ficam a conversa (uma coluna) e, quando o
   * cliente tem O.S. em andamento, o painel de contexto à direita dela. O
   * painel mora AQUI DENTRO, e não ao lado do drawer, por causa do truque de
   * `marginRight: -drawerWidth` logo abaixo — um irmão entre este Paper e o
   * drawer seria puxado 320px para baixo dele.
   */
  mainWrapper: {
    flex: 1,
    height: "100%",
    display: "flex",
    flexDirection: "row",
    overflow: "hidden",
    borderTopLeftRadius: 0,
    borderBottomLeftRadius: 0,
    borderLeft: "0",
    marginRight: -drawerWidth,
    transition: theme.transitions.create("margin", {
      easing: theme.transitions.easing.sharp,
      duration: theme.transitions.duration.leavingScreen,
    }),
  },

  mainWrapperShift: {
    borderTopRightRadius: 0,
    borderBottomRightRadius: 0,
    transition: theme.transitions.create("margin", {
      easing: theme.transitions.easing.easeOut,
      duration: theme.transitions.duration.enteringScreen,
    }),
    marginRight: 0,
  },

  // A coluna da conversa: cabeçalho, etiquetas, mensagens e campo. `minWidth:
  // 0` é o que deixa o painel ao lado caber sem a conversa se recusar a
  // encolher.
  conversa: {
    flex: 1,
    minWidth: 0,
    height: "100%",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
}));

const Ticket = ({ onVoltar }) => {
  const { ticketId } = useParams();
  const history = useHistory();
  const classes = useStyles();

  const { user } = useContext(AuthContext);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [contact, setContact] = useState({});
  const [ticket, setTicket] = useState({});
  // Lupa da conversa: a barra aberta e a mensagem a mostrar. O alvo leva um
  // número que muda a cada pedido — escolher a mesma mensagem de novo rola de
  // novo, em vez de não fazer nada.
  const [buscaAberta, setBuscaAberta] = useState(false);
  const [alvoDaBusca, setAlvoDaBusca] = useState(null);

  const socketManager = useContext(SocketContext);
  const { currentTicket } = useContext(TicketsContext);
  // Fora do array de dependências: expressão ali não é checável
  // estaticamente. Mesma armadilha do KanbanChatDrawer.
  const marcaDeAbertura = currentTicket?.code;

  useEffect(() => {
    setLoading(true);
    /*
     * Havia aqui um "debounce" de 500 ms — e outro de 500 ms na lista de
     * mensagens, em série: abrir uma conversa custava 1 s antes do primeiro
     * pedido sair. Debounce é para texto digitado; clique não se repete.
     *
     * `ativo` cobre o que a espera cobria por acidente: quem troca de conversa
     * antes da resposta chegar não pode ver a anterior pintar por cima.
     */
    let ativo = true;
    const delayDebounceFn = setTimeout(() => {
      const fetchTicket = async () => {
        try {
          const { data } = await api.get("/tickets/u/" + ticketId);
          if (!ativo) return;
          const { queueId } = data;
          const { queues, profile } = user;

          // Ticket sem fila (tipicamente pendente, ainda não distribuído) é
          // visível para qualquer atendente — senão clicar nele na lista
          // devolveria "não autorizado".
          const queueAllowed = !queueId || queues.find((q) => q.id === queueId);
          if (!queueAllowed && profile !== "admin" && !user.verTodasConversas && !data.participando) {
            toast.error(i18n.t("tickets.toasts.unauthorized"));
            history.push("/tickets");
            return;
          }

          setContact(data.contact);
          setTicket(data);
          setLoading(false);
        } catch (err) {
          if (!ativo) return;
          setLoading(false);
          toastError(err);
        }
      };
      fetchTicket();
    }, 0);
    return () => {
      ativo = false;
      clearTimeout(delayDebounceFn);
    };
    // marcaDeAbertura entra nas dependências por causa do ACEITAR: o ticket é
    // o mesmo, a URL não muda e sem ela nada aqui remontaria — o painel
    // seguiria em modo leitura, de campo desabilitado, com o atendimento já
    // aceito. Depender do socket para isso deixa a tela presa quando o evento
    // demora ou se perde.
  }, [ticketId, user, history, marcaDeAbertura]);

  // O id, e não o objeto: `ticket` é trocado a cada atualização do atendimento,
  // e com ele nas dependências o efeito abaixo saía e voltava à sala da
  // conversa várias vezes por mensagem (ver MessagesList).
  const idDoTicket = ticket.id;

  useEffect(() => {
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);

    socket.on("ready", () => socket.emit("joinChatBox", `${idDoTicket}`));

    // O socket caiu e voltou: quem aceitou, transferiu ou finalizou nesse
    // intervalo não chega mais por evento. Relê o atendimento.
    socket.onReconnect(async () => {
      if (!ticketId) return;
      try {
        const { data } = await api.get("/tickets/u/" + ticketId);
        if (data?.id !== idDoTicket) return;
        setTicket(data);
        if (data.contact) setContact(data.contact);
      } catch (err) {
        // Sem aviso: o próximo evento do socket segue valendo.
      }
    });

    socket.on(`company-${companyId}-ticket`, (data) => {
      if (data.action === "update" && data.ticket.id === idDoTicket) {
        setTicket(data.ticket);
      }

      /*
       * "delete" neste canal significa duas coisas diferentes, e só uma delas
       * é motivo para sair da conversa:
       *
       *   sem motivo            o ticket foi APAGADO (DELETE /tickets/:id)
       *   motivo mudouDePainel  ele só saiu da lista do status antigo
       *
       * O segundo é emitido a cada troca de status — inclusive quando o
       * próprio atendente aceita o atendimento. Tratando os dois igual, aceitar
       * expulsava quem aceitou: a lista ia para Atendendo e a direita voltava
       * para "Selecione um ticket". Ver UpdateTicketService.
       */
      if (
        data.action === "delete" &&
        data.ticketId === idDoTicket &&
        data.motivo !== "mudouDePainel"
      ) {
        history.push("/tickets");
      }
    });

    socket.on(`company-${companyId}-contact`, (data) => {
      if (data.action === "update") {
        setContact((prevState) => {
          if (prevState.id === data.contact?.id) {
            return { ...prevState, ...data.contact };
          }
          return prevState;
        });
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [ticketId, idDoTicket, history, socketManager]);

  // A busca é de UMA conversa: trocar de atendimento fecha a barra — salvo
  // quando a conversa foi aberta pela busca da lista, como no WhatsApp: aí a
  // lupa já abre com o termo e vai até a mensagem achada.
  const buscaDaLista =
    currentTicket?.busca && currentTicket.uuid === ticketId
      ? currentTicket.busca
      : null;
  const [buscaInicial, setBuscaInicial] = useState(null);
  useEffect(() => {
    setAlvoDaBusca(null);
    setBuscaInicial(buscaDaLista);
    setBuscaAberta(Boolean(buscaDaLista));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketId, marcaDeAbertura]);

  const irParaMensagem = (id) =>
    setAlvoDaBusca((anterior) => ({ id, n: (anterior?.n || 0) + 1 }));

  const handleDrawerOpen = () => {
    setDrawerOpen(true);
  };

  const handleDrawerClose = () => {
    setDrawerOpen(false);
  };

  const renderTicketInfo = () => {
    if (ticket.user !== undefined) {
      return (
        <TicketInfo
          contact={contact}
          ticket={ticket}
          onClick={handleDrawerOpen}
        />
      );
    }
  };

  /*
   * O id para a lista de mensagens, ANTES de `/tickets/u/` responder.
   *
   * Quem clicou no card já tem o id do atendimento (`currentTicket`, com o
   * mesmo uuid da URL): com ele as mensagens são pedidas JUNTO com o
   * atendimento, e não depois — eram duas idas e voltas à VPS em série.
   * Só vale quando o uuid bate; senão espera o atendimento, como antes. E o
   * `ticket` em memória só serve se for o da URL: trocando de conversa, ele
   * ainda é o anterior até a resposta chegar.
   */
  const idDasMensagens =
    ticket?.uuid === ticketId && ticket?.id
      ? ticket.id
      : currentTicket?.uuid === ticketId && currentTicket?.id
      ? currentTicket.id
      : undefined;

  const renderMessagesList = () => {
    return (
      <>
        <MessagesList
          ticket={ticket}
          ticketId={idDasMensagens}
          isGroup={ticket.isGroup}
          alvoDaBusca={alvoDaBusca}
        ></MessagesList>
        {ticket?.whatsapp?.channel === "official" && (
          <ConversationWindow ticket={ticket} />
        )}
        <MessageInput
          ticketId={ticket.id}
          ticketStatus={ticket.status}
          contactId={contact.id}
          ticketUser={ticket.user}
          participando={!!ticket.participando}
          whatsappId={ticket.whatsappId}
          contactName={contact.name}
        />
      </>
    );
  };

  return (
    <div className={classes.root} id="drawer-container">
      <Paper
        variant="outlined"
        elevation={0}
        className={clsx(classes.mainWrapper, {
          [classes.mainWrapperShift]: drawerOpen,
        })}
      >
        <div className={classes.conversa}>
          <TicketHeader loading={loading} onVoltar={onVoltar}>
            {renderTicketInfo()}
            <TicketActionButtons
              ticket={ticket}
              onBuscar={() => setBuscaAberta((aberta) => !aberta)}
              buscaAberta={buscaAberta}
            />
          </TicketHeader>
          {buscaAberta && ticket.id && (
            <ConversationSearch
              ticketId={ticket.id}
              inicial={buscaInicial}
              onIrPara={irParaMensagem}
              onFechar={() => {
                setBuscaAberta(false);
                setAlvoDaBusca(null);
                setBuscaInicial(null);
              }}
            />
          )}
          <Paper>
            <TagsContainer ticket={ticket} />
          </Paper>
          <ReplyMessageProvider>{renderMessagesList()}</ReplyMessageProvider>
        </div>
        {/*
          * O contexto do atendimento — a O.S. em andamento e as tarefas
          * pendentes deste lead — à vista, sem abrir a gaveta. Some enquanto
          * a gaveta do contato está aberta: ela já traz o histórico de O.S.
          * inteiro, e as duas juntas deixariam a conversa espremida entre
          * dois painéis dizendo a mesma coisa.
          */}
        {!drawerOpen && !loading && (
          <TicketContextPanel
            contact={contact}
            ticket={ticket}
            onVerHistorico={handleDrawerOpen}
          />
        )}
      </Paper>
      <ContactDrawer
        open={drawerOpen}
        handleDrawerClose={handleDrawerClose}
        contact={contact}
        loading={loading}
        ticket={ticket}
      />
    </div>
  );
};

export default Ticket;
