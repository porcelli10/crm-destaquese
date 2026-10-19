import React, { useEffect, useContext } from "react";
import { useParams, useHistory } from "react-router-dom";
import { makeStyles } from "@material-ui/core/styles";
import Paper from "@material-ui/core/Paper";

import TicketsManagerTabs from "../../components/TicketsManagerTabs/";
import Ticket from "../../components/Ticket/";
import { TicketsContext } from "../../context/Tickets/TicketsContext";

/*
 * A tela de atendimentos no CELULAR (abaixo de `md`).
 *
 * Era uma troca "Ticket / Atendimentos" no topo (BottomNavigation), e cada
 * troca DESMONTAVA a lista: voltar de uma conversa recarregava tudo, voltava
 * para o topo e zerava os filtros. Agora é o desenho do WhatsApp:
 *
 * - sem atendimento na URL, a lista ocupa a tela;
 * - com atendimento, a conversa ocupa a tela, com uma seta de voltar no
 *   cabeçalho dela.
 *
 * A lista fica MONTADA por baixo da conversa (só escondida): é isso que faz o
 * voltar cair na mesma posição, na mesma aba e com os mesmos filtros. Quem
 * decide o que aparece é a URL — o `TicketsContext` já navega para
 * `/tickets/<uuid>` quando um atendimento é escolhido ou aceito.
 */
const useStyles = makeStyles(() => ({
  root: {
    height: "calc(100% - 48px)",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
  painel: {
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
  escondido: {
    display: "none",
  },
}));

const TicketAdvanced = () => {
  const classes = useStyles();
  const history = useHistory();
  const { ticketId } = useParams();
  const { setCurrentTicket } = useContext(TicketsContext);

  useEffect(() => {
    return () => {
      setCurrentTicket({ id: null, code: null });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Limpa o atendimento escolhido ANTES de voltar: o contexto navega para a
  // conversa sempre que ele muda, e escolher o mesmo de novo precisa disparar.
  const voltar = () => {
    setCurrentTicket({ id: null, code: null });
    history.push("/tickets");
  };

  return (
    <Paper square elevation={0} className={classes.root}>
      <div className={ticketId ? classes.escondido : classes.painel}>
        <TicketsManagerTabs />
      </div>
      {ticketId && (
        <div className={classes.painel}>
          <Ticket onVoltar={voltar} />
        </div>
      )}
    </Paper>
  );
};

export default TicketAdvanced;
