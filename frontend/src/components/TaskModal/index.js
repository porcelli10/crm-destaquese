import React, { useContext, useEffect, useState } from "react";
import { toast } from "react-toastify";

import Button from "@material-ui/core/Button";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import MenuItem from "@material-ui/core/MenuItem";
import Switch from "@material-ui/core/Switch";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";
import {
  LEMBRETES,
  deDatetimeLocal,
  paraDatetimeLocal,
  sugestaoDePrazo,
} from "../../helpers/tarefas";

const useStyles = makeStyles((theme) => ({
  campos: {
    display: "flex",
    flexDirection: "column",
    gap: theme.spacing(2),
    minWidth: 360,
    [theme.breakpoints.down("xs")]: {
      minWidth: 0,
    },
  },
  linha: {
    display: "flex",
    gap: theme.spacing(2),
    "& > *": { flex: 1 },
    [theme.breakpoints.down("xs")]: {
      flexDirection: "column",
    },
  },
  vinculo: {
    fontSize: 12.5,
    color: theme.palette.tintaSuave,
    padding: "8px 10px",
    borderRadius: 8,
    border: `1px solid ${theme.palette.borda}`,
    backgroundColor: theme.palette.superficie2,
  },
  ajuda: {
    fontSize: 12,
    color: theme.palette.tintaSuave,
  },
}));

/**
 * O modal da tarefa — criar e editar, dos três lugares: a aba Tarefas, o ⋮
 * da conversa e o detalhe do card do Kanban.
 *
 * - `ticket` (opcional) amarra a tarefa ao atendimento: ela passa a aparecer
 *   no card e ao lado da conversa. A ficha do vínculo é só leitura aqui —
 *   quem quer uma tarefa solta abre pela aba Tarefas.
 * - O prazo é `datetime-local`, no fuso do navegador; o helper converte para
 *   instante absoluto na ida e na volta. `toISOString()` direto no valor do
 *   input daria três horas de erro.
 * - O lembrete só aparece com prazo marcado: lembrete sem prazo não tem de
 *   quê lembrar (o servidor também o zera).
 * - O responsável nasce como quem está criando: tarefa sem dono não apita
 *   para ninguém.
 */
const TaskModal = ({ open, onClose, task, ticket, onSaved }) => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [comPrazo, setComPrazo] = useState(true);
  const [dueAt, setDueAt] = useState("");
  const [lembrete, setLembrete] = useState(15);
  const [userId, setUserId] = useState("");
  const [usuarios, setUsuarios] = useState([]);
  const [salvando, setSalvando] = useState(false);

  const editando = !!task?.id;

  // Fora do array de dependências: o objeto `user` pode trocar de identidade
  // sem mudar de pessoa, e isso resetaria o formulário no meio da digitação.
  const usuarioId = user?.id;

  useEffect(() => {
    if (!open) return;
    if (task) {
      setTitle(task.title || "");
      setDescription(task.description || "");
      setComPrazo(!!task.dueAt);
      setDueAt(task.dueAt ? paraDatetimeLocal(task.dueAt) : sugestaoDePrazo());
      setLembrete(Number(task.remindMinutesBefore) || 0);
      setUserId(task.userId ? String(task.userId) : "");
    } else {
      setTitle("");
      setDescription("");
      setComPrazo(true);
      setDueAt(sugestaoDePrazo());
      setLembrete(15);
      setUserId(usuarioId ? String(usuarioId) : "");
    }
  }, [open, task, usuarioId]);

  useEffect(() => {
    if (!open) return;
    let vivo = true;
    api
      .get("/users/list")
      .then(({ data }) => {
        if (vivo) setUsuarios(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        /* sem a lista, o seletor fica só com quem está logado */
      });
    return () => {
      vivo = false;
    };
  }, [open]);

  const handleSalvar = async () => {
    if (!title.trim()) {
      toast.error("Informe o título da tarefa.");
      return;
    }
    if (comPrazo && !dueAt) {
      toast.error("Informe o dia e a hora, ou desligue o prazo.");
      return;
    }
    setSalvando(true);
    try {
      const corpo = {
        title: title.trim(),
        description,
        dueAt: comPrazo ? deDatetimeLocal(dueAt) : null,
        remindMinutesBefore: comPrazo ? lembrete : 0,
        userId: userId ? Number(userId) : null,
      };
      let salva;
      if (editando) {
        const { data } = await api.put(`/tasks/${task.id}`, corpo);
        salva = data;
      } else {
        const { data } = await api.post("/tasks", {
          ...corpo,
          ticketId: ticket?.id || task?.ticketId || null,
        });
        salva = data;
      }
      toast.success(editando ? "Tarefa atualizada." : "Tarefa criada.");
      if (typeof onSaved === "function") onSaved(salva);
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const contato = ticket?.contact || task?.ticket?.contact || task?.contact;
  const opcoesDeUsuario = usuarios.length
    ? usuarios
    : user?.id
    ? [{ id: user.id, name: user.name }]
    : [];

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" scroll="paper">
      <DialogTitle>{editando ? "Editar tarefa" : "Nova tarefa"}</DialogTitle>
      <DialogContent dividers>
        <div className={classes.campos}>
          {contato && (
            <div className={classes.vinculo}>
              Para o atendimento de <strong>{contato.name || contato.number}</strong>
              {contato.number && contato.name ? ` · ${contato.number}` : ""}
              {" — "}a tarefa aparece no card do Kanban e ao lado da conversa.
            </div>
          )}

          <TextField
            label="O que precisa ser feito"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            variant="outlined"
            size="small"
            autoFocus
            fullWidth
            inputProps={{ maxLength: 200 }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSalvar();
              }
            }}
          />

          <TextField
            label="Detalhes (opcional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            variant="outlined"
            size="small"
            fullWidth
            multiline
            minRows={2}
            maxRows={6}
          />

          <FormControlLabel
            control={
              <Switch
                checked={comPrazo}
                onChange={(e) => setComPrazo(e.target.checked)}
                color="primary"
              />
            }
            label="Marcar dia e hora"
          />

          {comPrazo && (
            <div className={classes.linha}>
              <TextField
                label="Quando"
                type="datetime-local"
                value={dueAt}
                onChange={(e) => setDueAt(e.target.value)}
                variant="outlined"
                size="small"
                InputLabelProps={{ shrink: true }}
              />
              <TextField
                select
                label="Avisar"
                value={lembrete}
                onChange={(e) => setLembrete(Number(e.target.value))}
                variant="outlined"
                size="small"
              >
                {LEMBRETES.map((l) => (
                  <MenuItem key={l.minutos} value={l.minutos}>
                    {l.rotulo}
                  </MenuItem>
                ))}
              </TextField>
            </div>
          )}

          <TextField
            select
            label="Responsável"
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            variant="outlined"
            size="small"
            fullWidth
          >
            <MenuItem value="">Sem responsável</MenuItem>
            {opcoesDeUsuario.map((u) => (
              <MenuItem key={u.id} value={String(u.id)}>
                {u.name}
              </MenuItem>
            ))}
          </TextField>

          <Typography className={classes.ajuda}>
            {comPrazo
              ? "O responsável recebe o aviso no painel na hora marcada (e uma notificação do sistema se a aba estiver em segundo plano)."
              : "Sem dia e hora a tarefa fica na lista, sem aviso."}
          </Typography>
        </div>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={salvando}>
          Cancelar
        </Button>
        <Button
          onClick={handleSalvar}
          color="primary"
          variant="contained"
          disableElevation
          disabled={salvando}
          startIcon={salvando ? <CircularProgress size={14} /> : null}
        >
          {editando ? "Salvar" : "Criar tarefa"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default TaskModal;
