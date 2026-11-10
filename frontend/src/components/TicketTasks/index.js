import React, { useCallback, useContext, useEffect, useState } from "react";
import { toast } from "react-toastify";

import Button from "@material-ui/core/Button";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";
import AddOutlinedIcon from "@material-ui/icons/AddOutlined";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { mensagemAoAlternar } from "../../helpers/tarefas";
import { SocketContext } from "../../context/Socket/SocketContext";
import ConfirmationModal from "../ConfirmationModal";
import TaskItem from "../TaskItem";
import TaskModal from "../TaskModal";

const useStyles = makeStyles((theme) => ({
  lista: {
    display: "flex",
    flexDirection: "column",
    gap: 6,
  },
  vazio: {
    fontSize: 12.5,
    color: theme.palette.tintaSuave,
  },
  rodape: {
    marginTop: 6,
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  },
  concluidas: {
    fontSize: 11.5,
    color: theme.palette.tintaSuave,
    cursor: "pointer",
    "&:hover": { textDecoration: "underline" },
  },
}));

/**
 * As tarefas de UM CLIENTE, com tudo o que dá para fazer com elas (concluir,
 * editar, excluir, criar). Vive no detalhe do card do Kanban e no painel ao
 * lado da conversa — o mesmo bloco, para o card e a conversa não discordarem
 * sobre o que está pendente.
 *
 * A lista é pelo CONTATO (`contactId`), não pelo ticket: a tarefa é sobre a
 * pessoa, e o mesmo cliente pode ter card em dois funis (foi assim que a
 * primeira tarefa do Fabio "não apareceu" — estava no card do outro funil).
 * O `ticketId` serve só para a tarefa NOVA nascer amarrada ao atendimento
 * de onde foi criada. Sem `contactId` (ticket órfão), cai no ticket.
 *
 * - Busca as PENDENTES; as concluídas ficam atrás de um clique ("ver N
 *   concluídas"), senão uma conversa antiga vira uma lista de tarefas
 *   riscadas.
 * - Escuta `company-<id>-task` e recarrega quando o evento é deste
 *   atendimento: a tarefa criada por um colega aparece sem F5, e concluir
 *   pelo painel some do card.
 * - `onChanged` avisa quem monta (o card do Kanban recarrega o quadro).
 */
const TicketTasks = ({ ticketId, contactId, ticket, onChanged, onCarregou }) => {
  const classes = useStyles();
  const socketManager = useContext(SocketContext);

  const [pendentes, setPendentes] = useState([]);
  const [concluidas, setConcluidas] = useState(null);
  const [totalConcluidas, setTotalConcluidas] = useState(0);
  const [modal, setModal] = useState({ open: false, task: null });
  const [apagando, setApagando] = useState(null);

  const notify = useCallback(() => {
    if (typeof onChanged === "function") onChanged();
  }, [onChanged]);

  // O recorte da lista: pelo contato quando há; senão pelo ticket.
  const recorte = contactId ? { contactId } : { ticketId };
  const chaveDoRecorte = contactId ? `c${contactId}` : `t${ticketId}`;

  const carregar = useCallback(async () => {
    if (!ticketId && !contactId) return;
    try {
      const [{ data: p }, { data: c }] = await Promise.all([
        api.get("/tasks", {
          params: { ...recorte, escopo: "todas", situacao: "pendentes", pageSize: 100 },
        }),
        api.get("/tasks", {
          params: { ...recorte, escopo: "todas", situacao: "concluidas", pageSize: 1 },
        }),
      ]);
      setPendentes(p.tasks || []);
      setTotalConcluidas(c.count || 0);
      if (typeof onCarregou === "function") {
        onCarregou({ pendentes: (p.tasks || []).length, concluidas: c.count || 0 });
      }
    } catch (err) {
      // Contexto, não ação: sem toast por cima da conversa a cada abertura.
      console.error("[TicketTasks] falha ao carregar as tarefas", err);
    }
    // `recorte` deriva dos dois ids; a chave é o que muda de verdade.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveDoRecorte, onCarregou]);

  const carregarConcluidas = async () => {
    try {
      const { data } = await api.get("/tasks", {
        params: { ...recorte, escopo: "todas", situacao: "concluidas", pageSize: 50 },
      });
      setConcluidas(data.tasks || []);
    } catch (err) {
      toastError(err);
    }
  };

  useEffect(() => {
    setConcluidas(null);
    carregar();
  }, [carregar]);

  useEffect(() => {
    if (!ticketId && !contactId) return undefined;
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);
    if (!socket) return undefined;

    const aoMudar = (data) => {
      const t = data?.task;
      if (!t) return;
      // O `delete` vem só com id/ticketId/contactId; qualquer um dos dois
      // casando basta para recarregar.
      const meu =
        (contactId && Number(t.contactId) === Number(contactId)) ||
        (ticketId && Number(t.ticketId) === Number(ticketId));
      if (meu) {
        carregar();
        if (concluidas) carregarConcluidas();
      }
    };
    socket.on(`company-${companyId}-task`, aoMudar);
    return () => {
      socket.off(`company-${companyId}-task`, aoMudar);
    };
    // `carregarConcluidas` fecha sobre ticketId, que já está nas dependências.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socketManager, ticketId, contactId, carregar, concluidas !== null]);

  const alternar = async (task) => {
    try {
      const { data } = await api.put(`/tasks/${task.id}`, {
        status: task.status === "concluida" ? "pendente" : "concluida",
      });
      // Concluir uma tarefa única abre a próxima atividade, no mesmo
      // atendimento. A recorrente só ganha a frase: a próxima vez dela já
      // existe, e é a única em que a caixa marcada "não fica marcada".
      const concluiu = task.status !== "concluida" && data?.status === "concluida";
      if (concluiu) setModal({ open: true, task: null, proximaDe: task });
      else if (data?.recurrence && task.status !== "concluida") {
        toast.success(mensagemAoAlternar(task, data));
      }
      await carregar();
      if (concluidas) await carregarConcluidas();
      notify();
    } catch (err) {
      toastError(err);
    }
  };

  const apagar = async () => {
    if (!apagando) return;
    try {
      await api.delete(`/tasks/${apagando.id}`);
      toast.success("Tarefa excluída.");
      setApagando(null);
      await carregar();
      if (concluidas) await carregarConcluidas();
      notify();
    } catch (err) {
      toastError(err);
    }
  };

  const linhas = concluidas ? [...pendentes, ...concluidas] : pendentes;

  return (
    <div>
      <TaskModal
        open={modal.open}
        task={modal.task}
        proximaDe={modal.proximaDe}
        ticket={ticket || { id: ticketId }}
        onClose={() => setModal({ open: false, task: null })}
        onSaved={() => {
          carregar();
          notify();
        }}
      />
      <ConfirmationModal
        title="Excluir esta tarefa?"
        open={!!apagando}
        onClose={() => setApagando(null)}
        onConfirm={apagar}
      >
        {apagando?.title}
      </ConfirmationModal>

      {linhas.length ? (
        <div className={classes.lista}>
          {linhas.map((t) => (
            <TaskItem
              key={t.id}
              task={t}
              compacto
              onToggle={alternar}
              onEdit={(task) => setModal({ open: true, task })}
              onDelete={setApagando}
            />
          ))}
        </div>
      ) : (
        <Typography className={classes.vazio}>
          Nenhuma tarefa pendente para este cliente.
        </Typography>
      )}

      <div className={classes.rodape}>
        <Button
          size="small"
          color="primary"
          startIcon={<AddOutlinedIcon />}
          onClick={() => setModal({ open: true, task: null })}
        >
          Nova tarefa
        </Button>
        {totalConcluidas > 0 && !concluidas && (
          <span className={classes.concluidas} onClick={carregarConcluidas} role="button" tabIndex={0}>
            ver {totalConcluidas} concluída{totalConcluidas > 1 ? "s" : ""}
          </span>
        )}
      </div>
    </div>
  );
};

export default TicketTasks;
