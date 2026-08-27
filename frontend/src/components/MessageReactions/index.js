import React from "react";

import { makeStyles } from "@material-ui/core/styles";
import Tooltip from "@material-ui/core/Tooltip";

const useStyles = makeStyles((theme) => ({
  /*
   * O selo PENDURA na quina de baixo do balão, meio para dentro e meio para
   * fora — é onde o WhatsApp o põe, e é o que amarra a reação à frase certa.
   *
   * Absoluto de propósito: em fluxo ele empurraria o conteúdo do balão e
   * mudaria a altura da mensagem conforme alguém reage. Quem abre espaço
   * embaixo é a margem que o balão ganha (`temReacao`), senão o selo cobriria
   * a mensagem seguinte.
   */
  selo: {
    position: "absolute",
    bottom: -12,
    left: 10,
    display: "flex",
    alignItems: "center",
    gap: 2,
    padding: "1px 6px",
    borderRadius: 12,
    fontSize: 13,
    lineHeight: "18px",
    // A superfície do tema, não branco fixo: sobre a lista escura um selo
    // claro apareceria como um borrão em volta do emoji.
    backgroundColor: theme.palette.superficie2,
    border: `1px solid ${theme.palette.borda}`,
    // Ele encosta na borda do balão e precisa passar por cima dela.
    zIndex: 1,
    // O emoji é conteúdo, não interface: clicar nele não faz nada, e um
    // cursor de texto sobre ele convidaria a selecionar.
    userSelect: "none",
    cursor: "default",
  },
}));

/**
 * As reações de uma mensagem, como no WhatsApp.
 *
 * São no máximo duas numa conversa de duas pessoas — a do cliente e a nossa —,
 * e o banco garante isso com o índice único `(messageId, fromMe)`.
 *
 * Até 2026-08-27 a reação virava uma MENSAGEM solta no meio da conversa
 * ("Reagiu com 👍"), desconectada da frase a que se referia: o atendente via
 * um balão sozinho e tinha de adivinhar a qual mensagem o polegar pertencia.
 */
const MessageReactions = ({ reactions }) => {
  const classes = useStyles();

  if (!reactions || reactions.length === 0) return null;

  const quem = (r) => (r.fromMe ? "Você reagiu" : "O cliente reagiu");
  const legenda = reactions.map((r) => `${quem(r)} com ${r.emoji}`).join(" · ");

  return (
    <Tooltip title={legenda}>
      {/*
        `aria-label` além do tooltip: um emoji sozinho é lido de forma
        imprevisível por leitor de tela, e sem a frase não dá para saber de
        que lado veio a reação. Mesma régua da bolinha da janela de 24h.
      */}
      <span className={classes.selo} role="img" aria-label={legenda}>
        {reactions.map((r) => (
          <span key={r.id}>{r.emoji}</span>
        ))}
      </span>
    </Tooltip>
  );
};

export default MessageReactions;
