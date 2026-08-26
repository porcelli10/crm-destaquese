import React, { useState, useEffect } from "react";
import { makeStyles } from "@material-ui/core";
import { green, red } from "@material-ui/core/colors";
import AccessTimeIcon from "@material-ui/icons/AccessTime";
import WhatsAppIcon from "@material-ui/icons/WhatsApp";

import useBaseDaJanela from "../../hooks/useBaseDaJanela";
import {
  JANELA_MS,
  estadoDaJanela
} from "../../helpers/janelaDeConversa";

/*
 * A régua é UMA, e mora em `helpers/janelaDeConversa`.
 *
 * O limiar de 24h estava escrito aqui e no `PainelTicketCard`, e o de 6h só
 * lá — então o painel dizia "está acabando" em âmbar enquanto este selo, na
 * conversa aberta ao lado, ainda mostrava verde. A mesma janela, contada por
 * duas réguas, com respostas diferentes na mesma tela.
 */
const WINDOW_MS = JANELA_MS;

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
  /*
   * O terceiro estado, que faltava: a janela está acabando.
   *
   * Este selo só conhecia aberta e fechada — verde até o último segundo e
   * vermelho depois. Quem olhava não tinha aviso nenhum: às 23h59 a conversa
   * parecia tão tranquila quanto às 2h. O âmbar é o que dá tempo de fazer
   * alguma coisa a respeito.
   */
  acabando: {
    color: theme.palette.warning.dark,
    backgroundColor:
      theme.mode === "light"
        ? "rgba(255,152,0,0.10)"
        : "rgba(255,152,0,0.18)",
    border: `1px solid ${theme.palette.warning.main}`,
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

  /*
   * A base da janela saiu daqui para `hooks/useBaseDaJanela`: a bolinha do
   * cabeçalho precisa exatamente do mesmo valor, acompanhado do mesmo jeito.
   * Com duas cópias, uma se atualizaria quando o cliente escrevesse e a outra
   * não — e as duas ficam na mesma tela, uma acima da outra.
   */
  const baseAt = useBaseDaJanela(ticket);
  const [now, setNow] = useState(Date.now());

  // Tique de 1s para o contador andar.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Sem nenhuma mensagem do cliente ainda: não há janela para exibir.
  if (!baseAt) return null;

  const remaining = new Date(baseAt).getTime() + WINDOW_MS - now;
  const estado = estadoDaJanela(baseAt, now);
  const isOpen = remaining > 0;

  // O mesmo estado que pinta a bolinha do cabeçalho — daí os dois nunca se
  // contradizerem.
  const classeDoEstado =
    estado === "fechada"
      ? classes.closed
      : estado === "acabando"
      ? classes.acabando
      : classes.open;

  return (
    <div className={classes.wrapper}>
      <span className={`${classes.pill} ${classeDoEstado}`}>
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
