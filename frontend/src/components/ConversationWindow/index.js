import React, { useState, useEffect, useContext, useRef } from "react";
import { makeStyles } from "@material-ui/core";
import { green, red } from "@material-ui/core/colors";
import AccessTimeIcon from "@material-ui/icons/AccessTime";
import WhatsAppIcon from "@material-ui/icons/WhatsApp";

import { SocketContext } from "../../context/Socket/SocketContext";

// Janela de conversação do WhatsApp: 24h a partir da última mensagem do cliente.
const WINDOW_MS = 24 * 60 * 60 * 1000;

const useStyles = makeStyles((theme) => ({
  wrapper: {
    display: "flex",
    justifyContent: "center",
    padding: "6px 0",
  },
  pill: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "4px 12px",
    borderRadius: 16,
    fontSize: 13,
    fontWeight: 600,
    lineHeight: 1.4,
  },
  open: {
    color: green[700],
    backgroundColor:
      theme.mode === "light" ? green[50] : "rgba(76,175,80,0.15)",
    border: `1px solid ${green[200]}`,
  },
  closed: {
    color: red[700],
    backgroundColor: theme.mode === "light" ? red[50] : "rgba(244,67,54,0.15)",
    border: `1px solid ${red[200]}`,
  },
  icon: {
    fontSize: 16,
  },
}));

// Formata milissegundos restantes como HH:MM:SS.
const formatRemaining = (ms) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = String(Math.floor(total / 3600)).padStart(2, "0");
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const s = String(total % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
};

/**
 * Selo com contagem regressiva da janela de conversação de 24h. Só faz sentido
 * no canal oficial (Meta Cloud API): fora da janela, só é possível enviar
 * template. A base é a última mensagem recebida do cliente (ticket.lastInboundAt),
 * atualizada em tempo real quando chega uma nova mensagem do cliente via socket.
 */
const ConversationWindow = ({ ticket }) => {
  const classes = useStyles();
  const socketManager = useContext(SocketContext);

  // Base = createdAt da última mensagem do cliente. Semente vem do backend;
  // o socket a reinicia quando o cliente responde.
  const [baseAt, setBaseAt] = useState(ticket?.lastInboundAt || null);
  const [now, setNow] = useState(Date.now());
  const ticketIdRef = useRef(ticket?.id);

  // Ao trocar de ticket, reinicia a base com o valor do novo ticket.
  useEffect(() => {
    ticketIdRef.current = ticket?.id;
    setBaseAt(ticket?.lastInboundAt || null);
  }, [ticket?.id, ticket?.lastInboundAt]);

  // Tique de 1s para o contador andar.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Reinicia a janela quando chega mensagem NOVA do cliente (fromMe === false).
  useEffect(() => {
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);

    const handler = (data) => {
      if (
        data.action === "create" &&
        data.message?.ticketId === ticketIdRef.current &&
        data.message?.fromMe === false
      ) {
        setBaseAt(data.message.createdAt);
      }
    };

    const eventName = `company-${companyId}-appMessage`;
    socket.on(eventName, handler);
    // Removemos só o nosso handler (não desconectamos o socket compartilhado).
    return () => socket.off(eventName, handler);
  }, [socketManager]);

  // Sem nenhuma mensagem do cliente ainda: não há janela para exibir.
  if (!baseAt) return null;

  const remaining = new Date(baseAt).getTime() + WINDOW_MS - now;
  const isOpen = remaining > 0;

  return (
    <div className={classes.wrapper}>
      <span
        className={`${classes.pill} ${isOpen ? classes.open : classes.closed}`}
      >
        {isOpen ? (
          <>
            <WhatsAppIcon className={classes.icon} />
            {`Janela de conversação: ${formatRemaining(remaining)}`}
          </>
        ) : (
          <>
            <AccessTimeIcon className={classes.icon} />
            Janela fechada — só é possível enviar template
          </>
        )}
      </span>
    </div>
  );
};

export default ConversationWindow;
