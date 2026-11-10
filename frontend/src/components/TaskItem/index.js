import React, { Suspense, lazy, useState } from "react";
import { useHistory } from "react-router-dom";
import { toast } from "react-toastify";

import Checkbox from "@material-ui/core/Checkbox";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import { makeStyles } from "@material-ui/core/styles";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import EditOutlinedIcon from "@material-ui/icons/EditOutlined";
import ChatOutlinedIcon from "@material-ui/icons/ChatOutlined";
import AccessTimeOutlinedIcon from "@material-ui/icons/AccessTimeOutlined";
import RepeatIcon from "@material-ui/icons/Repeat";
import PersonOutlineIcon from "@material-ui/icons/PersonOutline";
import SmartphoneOutlinedIcon from "@material-ui/icons/SmartphoneOutlined";
import NoteOutlinedIcon from "@material-ui/icons/NoteOutlined";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import Tag from "../Tag";
import UserAvatar from "../UserAvatar";
import ContactModal from "../ContactModal";
import TicketNotes from "../TicketNotes";

// Os detalhes do lead (o mesmo modal do card do Kanban) entram sob demanda:
// ele importa a lista de tarefas, que importa esta linha — um import direto
// fecharia o ciclo CardDetailsModal → TicketTasks → TaskItem → CardDetailsModal.
const CardDetailsModal = lazy(() => import("../CardDetailsModal"));
import {
  SITUACOES,
  descreverRecorrencia,
  prazoCompleto,
  prazoCurto,
  situacaoDaTarefa,
} from "../../helpers/tarefas";

const useStyles = makeStyles((theme) => ({
  item: {
    display: "flex",
    alignItems: "flex-start",
    gap: 6,
    padding: "6px 8px 6px 2px",
    borderRadius: 8,
    border: `1px solid ${theme.palette.borda}`,
    backgroundColor: theme.palette.superficie2,
    "&:hover $acoes": {
      opacity: 1,
    },
  },
  concluida: {
    opacity: 0.6,
  },
  corpo: {
    flex: 1,
    minWidth: 0,
    paddingTop: 7,
  },
  titulo: {
    fontSize: 13.5,
    lineHeight: 1.3,
    color: theme.palette.tinta,
    overflowWrap: "anywhere",
  },
  riscado: {
    textDecoration: "line-through",
  },
  descricao: {
    fontSize: 12,
    color: theme.palette.tintaSuave,
    marginTop: 2,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
    display: "-webkit-box",
    "-webkit-line-clamp": 3,
    "-webkit-box-orient": "vertical",
    overflow: "hidden",
  },
  meta: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 5,
    fontSize: 11.5,
    color: theme.palette.tintaSuave,
  },
  prazo: {
    display: "inline-flex",
    alignItems: "center",
    gap: 3,
  },
  contato: {
    display: "inline-flex",
    alignItems: "center",
    gap: 3,
    cursor: "pointer",
    color: theme.palette.primary.main,
    "&:hover": { textDecoration: "underline" },
  },
  acoes: {
    display: "flex",
    flexShrink: 0,
    opacity: 0.6,
    transition: "opacity .15s",
  },
}));

/**
 * Uma tarefa numa linha: caixa de concluir, título, prazo pintado pela
 * situação, responsável e o atalho para a conversa. É a mesma linha na aba
 * Tarefas, no painel ao lado da conversa e no detalhe do card — três
 * desenhos divergiriam justamente na cor do prazo, que é o que a pessoa lê
 * primeiro.
 *
 * `compacto` esconde o contato: no painel da conversa e no card ele é
 * redundante — a tarefa está DENTRO do atendimento dele.
 */
const TaskItem = ({ task, onToggle, onEdit, onDelete, compacto = false }) => {
  const classes = useStyles();
  const history = useHistory();

  const [contatoAberto, setContatoAberto] = useState(false);
  const [detalhesAbertos, setDetalhesAbertos] = useState(false);
  const [notasAbertas, setNotasAbertas] = useState(false);
  const [avisando, setAvisando] = useState(false);

  const situacao = situacaoDaTarefa(task);
  const tom = SITUACOES[situacao];
  const concluida = task.status === "concluida";
  const contato = task.ticket?.contact || task.contact;
  const prazo = prazoCurto(task.dueAt);
  // A recorrente nunca fica "concluída": concluir é "feito por esta vez".
  const repete = descreverRecorrencia(task.recurrence, task.dueAt);

  // Estas ações só aparecem fora do `compacto` — no painel ao lado da conversa
  // e no card do Kanban a tarefa já está DENTRO do atendimento, então ver o
  // cliente, mandar o número e anotar são um clique de distância ali. O ntfy e
  // as anotações são do ATENDIMENTO (leem o número e as notas pelo ticket), e
  // por isso só existem quando a tarefa tem um atendimento vinculado.
  const ticketId = task.ticket?.id;
  const temTicket = Boolean(ticketId);
  const temContato = Boolean(contato?.id);

  const abrirConversa = () => {
    if (task.ticket?.uuid) history.push(`/tickets/${task.ticket.uuid}`);
  };

  // Mesmo caminho do ⋮ da conversa: o servidor lê o número do contato pelo
  // atendimento e publica no tópico ntfy da empresa; o motivo da recusa (sem
  // integração, número não discável, grupo) volta no toast.
  const enviarNumero = async (id = ticketId) => {
    if (!id) return;
    setAvisando(true);
    try {
      const { data } = await api.post(`/tickets/${id}/ntfy`);
      toast.success(`Número enviado para o celular: ${data.numero}`);
    } catch (err) {
      toastError(err);
    } finally {
      setAvisando(false);
    }
  };

  return (
    <div className={`${classes.item} ${concluida ? classes.concluida : ""}`}>
      <Tooltip title={concluida ? "Reabrir" : repete ? "Concluir esta vez" : "Concluir"}>
        <Checkbox
          size="small"
          color="primary"
          checked={concluida}
          onChange={() => onToggle && onToggle(task)}
          inputProps={{ "aria-label": concluida ? "Reabrir tarefa" : "Concluir tarefa" }}
        />
      </Tooltip>

      <div className={classes.corpo}>
        <Typography className={`${classes.titulo} ${concluida ? classes.riscado : ""}`}>
          {task.title}
        </Typography>
        {task.description && (
          <Typography className={classes.descricao} title={task.description}>
            {task.description}
          </Typography>
        )}
        <div className={classes.meta}>
          {prazo ? (
            <Tag color={tom.cor} title={prazoCompleto(task.dueAt)}>
              <span className={classes.prazo}>
                <AccessTimeOutlinedIcon style={{ fontSize: 12 }} />
                {concluida ? prazo : `${tom.rotulo} · ${prazo}`}
              </span>
            </Tag>
          ) : (
            !concluida && <Tag color={tom.cor}>{tom.rotulo}</Tag>
          )}

          {repete && (
            <span className={classes.prazo} title="Tarefa que se repete">
              <RepeatIcon style={{ fontSize: 12 }} />
              {repete}
            </span>
          )}

          {task.user && (
            <span
              style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
              title={`Responsável: ${task.user.name}`}
            >
              <UserAvatar user={task.user} size={16} />
              {task.user.name}
            </span>
          )}

          {!compacto && contato && (
            <span
              className={classes.contato}
              onClick={abrirConversa}
              role="link"
              tabIndex={0}
              onKeyDown={(e) => e.key === "Enter" && abrirConversa()}
              title="Abrir a conversa"
            >
              <ChatOutlinedIcon style={{ fontSize: 12 }} />
              {contato.name || contato.number}
            </span>
          )}
        </div>
      </div>

      <div className={classes.acoes}>
        {!compacto && temContato && (
          <Tooltip title="Detalhes do cliente">
            <IconButton
              size="small"
              // Com atendimento, os detalhes do lead inteiros (etapa, valor,
              // etiquetas, ficha, notas, tarefas, histórico) — o mesmo modal
              // do card do Kanban. Sem atendimento, só o cadastro do contato.
              onClick={() =>
                temTicket ? setDetalhesAbertos(true) : setContatoAberto(true)
              }
              aria-label="Detalhes do cliente"
            >
              <PersonOutlineIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
        {!compacto && temTicket && (
          <Tooltip title="Enviar número para o celular">
            <IconButton
              size="small"
              onClick={() => enviarNumero()}
              disabled={avisando}
              aria-label="Enviar número para o celular"
            >
              <SmartphoneOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
        {!compacto && temTicket && (
          <Tooltip title="Anotações do cliente">
            <IconButton
              size="small"
              onClick={() => setNotasAbertas(true)}
              aria-label="Anotações do cliente"
            >
              <NoteOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
        {onEdit && (
          <Tooltip title="Editar">
            <IconButton size="small" onClick={() => onEdit(task)} aria-label="Editar tarefa">
              <EditOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
        {onDelete && (
          <Tooltip title="Excluir">
            <IconButton size="small" onClick={() => onDelete(task)} aria-label="Excluir tarefa">
              <DeleteOutlineIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
      </div>

      {!compacto && temContato && contatoAberto && (
        <ContactModal
          open={contatoAberto}
          onClose={() => setContatoAberto(false)}
          contactId={contato.id}
        />
      )}

      {!compacto && temTicket && detalhesAbertos && (
        <Suspense fallback={null}>
          <CardDetailsModal
            open={detalhesAbertos}
            onClose={() => setDetalhesAbertos(false)}
            ticket={{ ...task.ticket, contact: contato }}
            onOpenTicket={(uuid) => {
              setDetalhesAbertos(false);
              if (uuid) history.push(`/tickets/${uuid}`);
            }}
            onCall={(id) => enviarNumero(id)}
          />
        </Suspense>
      )}

      {!compacto && temTicket && (
        <Dialog
          open={notasAbertas}
          onClose={() => setNotasAbertas(false)}
          fullWidth
          maxWidth="sm"
        >
          <DialogTitle>
            Anotações do cliente
            {contato?.name ? ` — ${contato.name}` : ""}
          </DialogTitle>
          <DialogContent dividers>
            <TicketNotes ticketId={ticketId} autoFocus />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
};

export default TaskItem;
