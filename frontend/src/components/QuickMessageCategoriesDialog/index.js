import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";

import Button from "@material-ui/core/Button";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import IconButton from "@material-ui/core/IconButton";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";
import EditIcon from "@material-ui/icons/EditOutlined";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import CheckIcon from "@material-ui/icons/Check";
import CloseIcon from "@material-ui/icons/Close";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import ConfirmationModal from "../ConfirmationModal";

/*
 * Categorias das respostas rápidas — só o admin abre esta janela (e o
 * servidor confere de novo). Apagar uma categoria NÃO apaga as respostas
 * dela: elas voltam para "Sem categoria".
 */

const useStyles = makeStyles((theme) => ({
  linha: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
    padding: theme.spacing(0.75, 0),
    borderBottom: `1px solid ${theme.palette.borda}`,
  },
  nome: { flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  total: { fontSize: "0.75rem", color: theme.palette.text.secondary, whiteSpace: "nowrap" },
  nova: { display: "flex", gap: theme.spacing(1), marginTop: theme.spacing(2) },
}));

const QuickMessageCategoriesDialog = ({ open, onClose, onChanged }) => {
  const classes = useStyles();
  const [categorias, setCategorias] = useState([]);
  const [nova, setNova] = useState("");
  const [editando, setEditando] = useState(null); // { id, name }
  const [apagando, setApagando] = useState(null);
  const [salvando, setSalvando] = useState(false);

  const carregar = async () => {
    try {
      const { data } = await api.get("/quick-message-categories");
      setCategorias(data.categorias || []);
    } catch (err) {
      toastError(err);
    }
  };

  useEffect(() => {
    if (open) carregar();
    else {
      setNova("");
      setEditando(null);
    }
  }, [open]);

  const avisarMudanca = async () => {
    await carregar();
    if (onChanged) onChanged();
  };

  const criar = async () => {
    if (!nova.trim()) return;
    setSalvando(true);
    try {
      await api.post("/quick-message-categories", { name: nova });
      setNova("");
      toast.success("Categoria criada.");
      await avisarMudanca();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const renomear = async () => {
    if (!editando?.name?.trim()) return;
    setSalvando(true);
    try {
      await api.put(`/quick-message-categories/${editando.id}`, { name: editando.name });
      setEditando(null);
      await avisarMudanca();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const apagar = async () => {
    try {
      await api.delete(`/quick-message-categories/${apagando.id}`);
      toast.success("Categoria apagada.");
      await avisarMudanca();
    } catch (err) {
      toastError(err);
    } finally {
      setApagando(null);
    }
  };

  return (
    <>
      <ConfirmationModal
        title={apagando ? `Apagar a categoria "${apagando.name}"?` : ""}
        open={!!apagando}
        onClose={() => setApagando(null)}
        onConfirm={apagar}
      >
        {apagando?.total
          ? `As ${apagando.total} respostas dela continuam existindo e ficam "Sem categoria".`
          : "Nenhuma resposta usa esta categoria."}
      </ConfirmationModal>

      <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
        <DialogTitle>Categorias das respostas rápidas</DialogTitle>
        <DialogContent dividers>
          {categorias.length === 0 && (
            <Typography variant="body2" color="textSecondary">
              Nenhuma categoria ainda. Crie a primeira abaixo — por exemplo
              "Orçamento", "Endereço", "Pós-venda".
            </Typography>
          )}

          {categorias.map((c) => (
            <div key={c.id} className={classes.linha}>
              {editando?.id === c.id ? (
                <>
                  <TextField
                    size="small"
                    variant="outlined"
                    value={editando.name}
                    autoFocus
                    fullWidth
                    inputProps={{ maxLength: 60 }}
                    onChange={(e) => setEditando({ ...editando, name: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") renomear();
                      if (e.key === "Escape") setEditando(null);
                    }}
                  />
                  <IconButton size="small" aria-label="Salvar nome" onClick={renomear} disabled={salvando}>
                    <CheckIcon fontSize="small" />
                  </IconButton>
                  <IconButton size="small" aria-label="Cancelar" onClick={() => setEditando(null)}>
                    <CloseIcon fontSize="small" />
                  </IconButton>
                </>
              ) : (
                <>
                  <span className={classes.nome}>{c.name}</span>
                  <span className={classes.total}>
                    {c.total} {c.total === 1 ? "resposta" : "respostas"}
                  </span>
                  <Tooltip title="Renomear">
                    <IconButton size="small" aria-label={`Renomear ${c.name}`}
                      onClick={() => setEditando({ id: c.id, name: c.name })}>
                      <EditIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title="Apagar">
                    <IconButton size="small" aria-label={`Apagar ${c.name}`} onClick={() => setApagando(c)}>
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </>
              )}
            </div>
          ))}

          <div className={classes.nova}>
            <TextField
              size="small"
              variant="outlined"
              label="Nova categoria"
              value={nova}
              fullWidth
              inputProps={{ maxLength: 60 }}
              onChange={(e) => setNova(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") criar();
              }}
            />
            <Button variant="contained" color="primary" onClick={criar} disabled={salvando || !nova.trim()}>
              Criar
            </Button>
          </div>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Fechar</Button>
        </DialogActions>
      </Dialog>
    </>
  );
};

export default QuickMessageCategoriesDialog;
