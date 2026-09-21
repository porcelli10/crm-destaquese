import React, { useCallback, useState } from "react";

import { makeStyles } from "@material-ui/core/styles";
import AssignmentTurnedInOutlinedIcon from "@material-ui/icons/AssignmentTurnedInOutlined";

import TicketServiceOrderPanel from "../TicketServiceOrderPanel";
import TicketTasks from "../TicketTasks";

export const LARGURA_DO_PAINEL = 264;

const useStyles = makeStyles((theme) => ({
  painel: {
    width: LARGURA_DO_PAINEL,
    flexShrink: 0,
    display: "flex",
    flexDirection: "column",
    borderLeft: `1px solid ${theme.palette.borda}`,
    backgroundColor: theme.palette.superficie,
    overflowY: "auto",
    ...theme.scrollbarStyles,
    // Abaixo disto a conversa já é estreita demais para dividir; a gaveta do
    // contato continua trazendo O.S. e o ⋮ continua criando tarefa.
    [theme.breakpoints.down("sm")]: {
      display: "none",
    },
  },
  escondido: {
    display: "none",
  },
  titulo: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    padding: "14px 14px 8px",
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.palette.tintaFraca,
  },
  tarefas: {
    padding: "0 12px 12px",
  },
}));

/**
 * A coluna de contexto ao lado da conversa: a O.S. em andamento do cliente e
 * as tarefas pendentes deste atendimento.
 *
 * Nasceu como painel só de O.S. (2026-09-18); as tarefas entraram em
 * 2026-09-21 e o painel virou o lugar comum do "o que está combinado com
 * este lead". Uma segunda coluna para as tarefas deixaria a conversa
 * espremida entre dois painéis.
 *
 * As DUAS seções ficam montadas sempre — é assim que elas carregam e dizem se
 * têm conteúdo (`onCarregou`). O painel só aparece quando ao menos uma tem:
 * um painel dizendo "nenhuma O.S., nenhuma tarefa" roubaria 264px de todo
 * atendimento para dizer nada.
 */
const TicketContextPanel = ({ contact, ticket, onVerHistorico }) => {
  const classes = useStyles();
  const [temOs, setTemOs] = useState(false);
  const [temTarefas, setTemTarefas] = useState(false);

  const aoCarregarTarefas = useCallback(({ pendentes }) => {
    setTemTarefas(pendentes > 0);
  }, []);

  const visivel = temOs || temTarefas;

  return (
    <aside
      className={`${classes.painel} ${visivel ? "" : classes.escondido}`}
      aria-label="Contexto do atendimento"
      aria-hidden={!visivel}
    >
      <TicketServiceOrderPanel
        contact={contact}
        ticket={ticket}
        onVerHistorico={onVerHistorico}
        onCarregou={setTemOs}
      />

      {ticket?.id && (
        <div className={temTarefas ? "" : classes.escondido}>
          <div className={classes.titulo}>
            <AssignmentTurnedInOutlinedIcon style={{ fontSize: 14 }} />
            Tarefas deste cliente
          </div>
          <div className={classes.tarefas}>
            <TicketTasks
              ticketId={ticket.id}
              contactId={contact?.id}
              ticket={ticket}
              onCarregou={aoCarregarTarefas}
            />
          </div>
        </div>
      )}
    </aside>
  );
};

export default TicketContextPanel;
