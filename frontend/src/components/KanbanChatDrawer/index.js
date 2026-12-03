import React, { useCallback, useContext, useEffect, useState } from "react";
import { useHistory } from "react-router-dom";

import { makeStyles } from "@material-ui/core/styles";
import Dialog from "@material-ui/core/Dialog";
import IconButton from "@material-ui/core/IconButton";
import Button from "@material-ui/core/Button";
import Avatar from "@material-ui/core/Avatar";
import Tooltip from "@material-ui/core/Tooltip";
import CircularProgress from "@material-ui/core/CircularProgress";
import CloseIcon from "@material-ui/icons/Close";
import OpenInNewIcon from "@material-ui/icons/OpenInNewOutlined";
import CheckCircleOutlineIcon from "@material-ui/icons/CheckCircleOutline";

import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import MessagesList from "../MessagesList";
import MessageInput from "../MessageInputCustom";
import ConversationWindow from "../ConversationWindow";
import { ReplyMessageProvider } from "../../context/ReplyingMessage/ReplyingMessageContext";
import { SocketContext } from "../../context/Socket/SocketContext";
import { AuthContext } from "../../context/Auth/AuthContext";
import TicketCloseModal from "../TicketCloseModal";
import useEscolhaDeAtendente from "../../hooks/useEscolhaDeAtendente";

const useStyles = makeStyles((theme) => ({
  /*
   * Janela no MEIO da tela, e alta o bastante para ler a conversa. O card de
   * detalhes, quando está aberto, fica por baixo e reaparece ao fechar.
   */
  paper: {
    width: 720,
    maxWidth: "calc(100vw - 32px)",
    height: "85vh",
    maxHeight: "calc(100vh - 32px)",
    margin: 16,
    display: "flex",
    flexDirection: "column",
    backgroundColor: theme.palette.superficie,
  },
  cabecalho: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
    padding: theme.spacing(1, 1.5),
    borderBottom: `1px solid ${theme.palette.chromeBorder}`,
    flexShrink: 0,
  },
  avatar: { width: 36, height: 36 },
  nome: {
    flex: 1,
    minWidth: 0,
    fontSize: "0.875rem",
    fontWeight: 700,
    color: theme.palette.text.primary,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  numero: {
    fontSize: "0.6875rem",
    color: theme.palette.text.secondary,
    fontVariantNumeric: "tabular-nums",
  },
  /*
   * O miolo precisa de `minHeight: 0` e `overflow: hidden`: sem isso o
   * MessagesList (que rola por dentro) empurra o campo de digitar para fora da
   * gaveta. É a mesma armadilha de flexbox já documentada no Kanban e nas O.S.
   */
  corpo: {
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
  centro: {
    flex: 1,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  aviso: {
    padding: theme.spacing(1.5),
    borderTop: `1px solid ${theme.palette.chromeBorder}`,
    fontSize: "0.75rem",
    color: theme.palette.text.secondary,
    textAlign: "center",
  },
}));

/**
 * Conversa com o lead sem sair do Kanban.
 *
 * ## Não reimplementa nada
 *
 * A lista de mensagens é o `MessagesList` de sempre e o envio é o
 * `MessageInputCustom` de sempre — os mesmos que a tela de Atendimentos usa.
 * Uma segunda implementação de renderizar ou enviar mensagem divergiria em
 * anexo, áudio, resposta citada, `ack`, autoria... e a divergência apareceria
 * como "pelo Kanban a mensagem sai diferente".
 *
 * O que existe aqui de novo é só a casca: a gaveta, o carregamento do ticket e
 * o socket.
 *
 * ## Janela no meio, por cima do card (2026-09-24)
 *
 * Era uma gaveta à direita. Pedido do cliente: abrir no MEIO da tela, por
 * cima do card de detalhes, sem fechá-lo — ao fechar a conversa a pessoa
 * volta às informações do lead. O nome do arquivo ficou por não custar nada
 * a quem já o importa.
 */
const KanbanChatDrawer = ({ open, ticketId, onClose, onTicketChanged }) => {
  const classes = useStyles();
  const history = useHistory();

  const { pedirAtendente, seletor: seletorDeAtendente } = useEscolhaDeAtendente();
  const socketManager = useContext(SocketContext);
  const { user } = useContext(AuthContext);

  const [ticket, setTicket] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [aceitando, setAceitando] = useState(false);
  const [fechando, setFechando] = useState(false);
  const [fecharAberto, setFecharAberto] = useState(false);

  const buscar = useCallback(async () => {
    if (!ticketId) return;
    setCarregando(true);
    try {
      const { data } = await api.get(`/tickets/${ticketId}`);
      setTicket(data);
    } catch (err) {
      toastError(err);
      onClose();
    } finally {
      setCarregando(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketId]);

  useEffect(() => {
    if (!open) {
      // Limpa ao fechar: sem isso, abrir o próximo card mostraria por um
      // instante a conversa do anterior.
      setTicket(null);
      return;
    }
    buscar();
  }, [open, buscar]);

  /*
   * O id sai para uma variável própria em vez de `ticket?.id` dentro do array
   * de dependências. Expressão complexa ali não é checável estaticamente, e no
   * efeito abaixo ela reassinaria o socket a cada atualização do objeto
   * `ticket` — inclusive as que o próprio socket provoca. É a mesma armadilha
   * de laço infinito já documentada no `TicketsManagerTabs` e na Agenda.
   */
  const ticketAberto = ticket?.id;

  useEffect(() => {
    if (!open || !ticketAberto) return undefined;

    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);

    // `joinChatBox` é o que faz as mensagens novas deste ticket chegarem —
    // sem ele a conversa só atualizaria ao reabrir a gaveta.
    socket.on("ready", () => socket.emit("joinChatBox", `${ticketAberto}`));
    socket.emit("joinChatBox", `${ticketAberto}`);

    const aoAtualizar = (data) => {
      if (data.action === "update" && data.ticket?.id === ticketAberto) {
        setTicket((atual) => ({ ...atual, ...data.ticket }));
      }
    };

    socket.on(`company-${companyId}-ticket`, aoAtualizar);

    return () => {
      socket.off(`company-${companyId}-ticket`, aoAtualizar);
    };
  }, [open, ticketAberto, socketManager]);

  const aceitar = async () => {
    const atendenteId = await pedirAtendente();
    if (!atendenteId) return;

    setAceitando(true);
    try {
      await api.put(`/tickets/${ticket.id}`, {
        status: "open",
        userId: atendenteId,
        // Terceiro botão Aceitar do painel — o mesmo pedido de saudação dos
        // outros dois. Quem decide o texto e se ela sai é o servidor.
        enviarSaudacao: true
      });
      toast.success("Atendimento aceito. Agora você pode responder.");
      await buscar();
      if (onTicketChanged) onTicketChanged();
    } catch (err) {
      toastError(err);
    } finally {
      setAceitando(false);
    }
  };

  /*
   * Finalizar o atendimento de dentro da conversa do Kanban.
   *
   * Passa pelo MESMO TicketCloseModal dos outros botões de finalizar (lista e
   * cabeçalho da conversa em Atendimentos): ele pergunta o motivo quando a
   * empresa exige e fecha direto quando não exige. O corpo do PUT é o do
   * cabeçalho, e é o UpdateTicketService que manda a despedida/avaliação,
   * grava o motivo, carimba a linha do tempo e despacha o `ticket.closed` que
   * RETOMA o agente de IA — um update próprio aqui pularia tudo isso.
   *
   * Devolve se deu certo: na falha o modal fica aberto, senão o atendente
   * acreditaria ter finalizado um atendimento que continua aberto.
   */
  const finalizar = async (motivo) => {
    if (!ticket) return false;
    setFechando(true);
    try {
      await api.put(`/tickets/${ticket.id}`, {
        status: "closed",
        userId: user?.id || null,
        useIntegration: false,
        promptId: null,
        integrationId: null,
        ...(motivo || {}),
      });
      toast.success("Atendimento finalizado.");
      setFecharAberto(false);
      if (onTicketChanged) onTicketChanged();
      onClose();
      return true;
    } catch (err) {
      toastError(err);
      return false;
    } finally {
      setFechando(false);
    }
  };

  const contato = ticket?.contact || {};
  const podeResponder = ticket?.status === "open";

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth={false}
      classes={{ paper: classes.paper }}
    >
      <div className={classes.cabecalho}>
        <Avatar src={contato.profilePicUrl} className={classes.avatar} />
        <div className={classes.nome}>
          {contato.name || "Contato"}
          <div className={classes.numero}>{contato.number}</div>
        </div>
        {!!ticket && (
          <Tooltip title="Abrir em Atendimentos">
            <IconButton
              size="small"
              aria-label="Abrir este atendimento na tela de Atendimentos"
              onClick={() => history.push(`/tickets/${ticket.uuid || ticket.id}`)}
            >
              <OpenInNewIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
        {/* Só em atendimento que não terminou: num encerrado não há o que
            finalizar. */}
        {!!ticket && ticket.status !== "closed" && (
          <Tooltip title="Finalizar atendimento">
            <IconButton
              size="small"
              aria-label="Finalizar atendimento"
              disabled={fechando}
              onClick={() => setFecharAberto(true)}
            >
              <CheckCircleOutlineIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
        <IconButton size="small" aria-label="Fechar conversa" onClick={onClose}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </div>

      <div className={classes.corpo}>
        {carregando && (
          <div className={classes.centro}>
            <CircularProgress size={24} />
          </div>
        )}

        {!carregando && ticket && (
          <ReplyMessageProvider>
            <MessagesList
              ticket={ticket}
              ticketId={ticket.id}
              isGroup={ticket.isGroup}
            />

            {/* No canal oficial a janela de 24h decide se dá para responder;
                sem este aviso o atendente digita e só descobre no erro. */}
            {ticket?.whatsapp?.channel === "official" && (
              <ConversationWindow ticket={ticket} />
            )}

            {podeResponder ? (
              <MessageInput
                ticketId={ticket.id}
                ticketStatus={ticket.status}
                contactId={contato.id}
                ticketUser={ticket.user}
                participando={!!ticket.participando}
                whatsappId={ticket.whatsappId}
                contactName={contato.name}
              />
            ) : (
              /*
               * O campo do MessageInput se desabilita sozinho fora de "open",
               * mas um campo cinza sem explicação é o pior dos dois mundos.
               * Aqui a razão fica escrita, com a saída ao lado.
               */
              <div className={classes.aviso}>
                {ticket.status === "pending" ? (
                  <>
                    Este atendimento está aguardando e ainda não é seu.
                    <div style={{ marginTop: 8 }}>
                      <Button
                        size="small"
                        variant="contained"
                        color="primary"
                        disabled={aceitando}
                        onClick={aceitar}
                      >
                        Aceitar e responder
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    Este atendimento está encerrado. Reabra em Atendimentos para
                    voltar a responder.
                  </>
                )}
              </div>
            )}
          </ReplyMessageProvider>
        )}
      </div>
      {seletorDeAtendente}
      <TicketCloseModal
        open={fecharAberto}
        loading={fechando}
        onClose={() => setFecharAberto(false)}
        onConfirm={finalizar}
        ticketId={ticket?.id}
      />
    </Dialog>
  );
};

export default KanbanChatDrawer;
