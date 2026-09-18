import React, { useCallback, useContext, useEffect, useState } from "react";

import Button from "@material-ui/core/Button";
import IconButton from "@material-ui/core/IconButton";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import NotesOutlinedIcon from "@material-ui/icons/NotesOutlined";

import { toast } from "react-toastify";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";
import UserAvatar from "../UserAvatar";

const useStyles = makeStyles((theme) => ({
  campo: {
    display: "flex",
    gap: 8,
    alignItems: "flex-start",
  },
  botao: {
    marginTop: 8,
    flexShrink: 0,
  },
  lista: {
    marginTop: 10,
    display: "flex",
    flexDirection: "column",
    gap: 8,
    maxHeight: 280,
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  nota: {
    display: "flex",
    gap: 8,
    padding: "8px 10px",
    borderRadius: 8,
    border: `1px solid ${theme.palette.borda}`,
    backgroundColor: theme.palette.superficie2,
  },
  corpo: {
    flex: 1,
    minWidth: 0,
  },
  meta: {
    fontSize: 11,
    color: theme.palette.tintaSuave,
    marginBottom: 2,
  },
  texto: {
    fontSize: 13,
    color: theme.palette.tinta,
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  },
  vazio: {
    fontSize: 13,
    color: theme.palette.tintaSuave,
    marginTop: 8,
  },
}));

const quando = (s) =>
  s
    ? new Date(s).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";

/**
 * As notas de um atendimento: um campo para escrever e o histórico.
 *
 * É o que o card do Kanban abre — o cliente pediu "um campo para escrever
 * uma nota e um histórico das já registradas", para as tentativas de contato
 * ("liguei 14h, caixa postal; pediu retorno amanhã"). São as MESMAS notas da
 * gaveta do contato na conversa (`TicketNotes`): a anotação feita no quadro
 * aparece na conversa, e vice-versa. Duas tabelas seriam dois históricos que
 * ninguém consulta juntos.
 *
 * Quem escreveu apaga a própria nota; admin apaga qualquer uma. Não há
 * edição: nota é registro de quem a fez, na hora em que fez — corrigir é
 * escrever outra.
 */
const TicketNotes = ({ ticketId, onChanged, autoFocus = false }) => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);

  const [notas, setNotas] = useState([]);
  const [texto, setTexto] = useState("");
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    if (!ticketId) return;
    setCarregando(true);
    try {
      const { data } = await api.get("/ticket-notes/list", {
        params: { ticketId },
      });
      setNotas(Array.isArray(data) ? data : []);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, [ticketId]);

  useEffect(() => {
    setNotas([]);
    setTexto("");
    carregar();
  }, [carregar]);

  const avisar = () => {
    if (typeof onChanged === "function") onChanged();
  };

  const handleSalvar = async () => {
    const nota = texto.trim();
    if (nota.length < 3) {
      toast.warn("Escreva a nota antes de salvar.");
      return;
    }
    setSalvando(true);
    try {
      const { data } = await api.post("/ticket-notes", { note: nota, ticketId });
      // A resposta vem com o autor; entra no topo sem recarregar a lista.
      setNotas((prev) => [data, ...prev]);
      setTexto("");
      avisar();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const handleApagar = async (nota) => {
    if (!window.confirm("Apagar esta nota?")) return;
    try {
      await api.delete(`/ticket-notes/${nota.id}`);
      setNotas((prev) => prev.filter((n) => n.id !== nota.id));
      avisar();
    } catch (err) {
      toastError(err);
    }
  };

  const podeApagar = (nota) =>
    user?.profile === "admin" || Number(nota.userId) === Number(user?.id);

  return (
    <div>
      <div className={classes.campo}>
        <TextField
          label="Escrever uma nota"
          placeholder="Ex.: liguei às 14h, caixa postal. Pediu retorno amanhã à tarde."
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            // Ctrl+Enter salva; Enter sozinho quebra linha, como num campo de
            // texto — anotação de ligação costuma ter mais de uma frase.
            if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
              e.preventDefault();
              handleSalvar();
            }
          }}
          variant="outlined"
          margin="dense"
          fullWidth
          multiline
          minRows={2}
          maxRows={6}
          autoFocus={autoFocus}
        />
        <Button
          className={classes.botao}
          color="primary"
          variant="contained"
          disableElevation
          disabled={salvando || texto.trim().length < 3}
          onClick={handleSalvar}
        >
          Salvar
        </Button>
      </div>

      {carregando && notas.length === 0 ? (
        <Typography className={classes.vazio}>Carregando notas…</Typography>
      ) : notas.length === 0 ? (
        <Typography className={classes.vazio}>
          Nenhuma nota ainda. O que for anotado aqui aparece também na
          conversa, na ficha do contato.
        </Typography>
      ) : (
        <div className={classes.lista}>
          {notas.map((n) => (
            <div className={classes.nota} key={n.id}>
              {n.user ? (
                <UserAvatar user={n.user} size={24} tooltip={n.user.name} />
              ) : (
                <NotesOutlinedIcon fontSize="small" color="disabled" />
              )}
              <div className={classes.corpo}>
                <div className={classes.meta}>
                  {n.user?.name || "Sem autor"} · {quando(n.createdAt)}
                </div>
                <div className={classes.texto}>{n.note}</div>
              </div>
              {podeApagar(n) && (
                <Tooltip title="Apagar nota">
                  <IconButton
                    size="small"
                    aria-label="Apagar nota"
                    onClick={() => handleApagar(n)}
                  >
                    <DeleteOutlineIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default TicketNotes;
