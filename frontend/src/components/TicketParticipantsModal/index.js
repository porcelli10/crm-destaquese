import React, { useContext, useEffect, useState } from "react";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  List,
  ListItem,
  ListItemAvatar,
  ListItemSecondaryAction,
  ListItemText,
  TextField,
  Tooltip,
  Typography,
} from "@material-ui/core";
import Autocomplete from "@material-ui/lab/Autocomplete";
import CloseIcon from "@material-ui/icons/Close";
import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";
import UserAvatar from "../UserAvatar";

/*
 * "Participantes" do atendimento (2026-12-04). O dono continua sendo quem
 * atende (o vendedor); o participante (o técnico) vê a conversa, recebe o
 * tempo real dela, escreve ao cliente e deixa nota interna. O servidor decide
 * quem pode adicionar (dono, admin, "Ver todas as conversas") — aqui só se
 * esconde o que ele recusaria.
 */
const TicketParticipantsModal = ({ open, onClose, ticket, participantes, ativo, onMudou }) => {
  const { user } = useContext(AuthContext);
  const [usuarios, setUsuarios] = useState([]);
  const [escolhido, setEscolhido] = useState(null);
  const [salvando, setSalvando] = useState(false);

  const donoId = Number(ticket?.userId) || null;
  const podeAdicionar =
    ativo &&
    (user?.profile === "admin" || user?.verTodasConversas === true ||
      (!!donoId && donoId === Number(user?.id)));

  useEffect(() => {
    if (!open || !podeAdicionar) return;
    setEscolhido(null);
    api
      .get("/users/list")
      .then(({ data }) => setUsuarios(Array.isArray(data) ? data : []))
      .catch(() => setUsuarios([]));
  }, [open, podeAdicionar]);

  const jaEstao = new Set([donoId, ...participantes.map((p) => Number(p.userId))]);
  const opcoes = usuarios.filter((u) => !jaEstao.has(Number(u.id)));

  const adicionar = async () => {
    if (!escolhido) return;
    setSalvando(true);
    try {
      await api.post(`/tickets/${ticket.id}/participants`, { userId: escolhido.id });
      toast.success(`${escolhido.name} agora participa deste atendimento.`);
      setEscolhido(null);
      onMudou && onMudou();
    } catch (err) {
      toastError(err);
    }
    setSalvando(false);
  };

  const remover = async (p) => {
    const saindo = Number(p.userId) === Number(user?.id);
    if (!window.confirm(saindo ? "Sair deste atendimento?" : `Tirar ${p.user?.name || "esta pessoa"} do atendimento?`)) return;
    try {
      await api.delete(`/tickets/${ticket.id}/participants/${p.userId}`);
      onMudou && onMudou();
    } catch (err) {
      toastError(err);
    }
  };

  const podeRemover = (p) =>
    Number(p.userId) === Number(user?.id) ||
    user?.profile === "admin" ||
    user?.verTodasConversas === true ||
    (!!donoId && donoId === Number(user?.id));

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Participantes do atendimento</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" color="textSecondary" gutterBottom>
          Quem atende continua sendo{" "}
          <strong>{ticket?.user?.name || "ninguém (sem atendente)"}</strong>. O
          participante vê a conversa, pode escrever ao cliente e deixar nota
          interna, sem virar dono.
        </Typography>

        {participantes.length === 0 ? (
          <Typography variant="body2" style={{ margin: "12px 0" }}>
            Ninguém foi adicionado ainda.
          </Typography>
        ) : (
          <List dense>
            {participantes.map((p) => (
              <ListItem key={p.userId}>
                <ListItemAvatar>
                  <UserAvatar user={p.user} size={32} />
                </ListItemAvatar>
                <ListItemText
                  primary={p.user?.name || `Usuário ${p.userId}`}
                  secondary={p.addedBy?.name ? `Adicionado por ${p.addedBy.name}` : null}
                />
                {podeRemover(p) && (
                  <ListItemSecondaryAction>
                    <Tooltip title={Number(p.userId) === Number(user?.id) ? "Sair" : "Remover"}>
                      <IconButton
                        edge="end"
                        aria-label="Remover participante"
                        onClick={() => remover(p)}
                      >
                        <CloseIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </ListItemSecondaryAction>
                )}
              </ListItem>
            ))}
          </List>
        )}

        {podeAdicionar ? (
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8 }}>
            <Autocomplete
              style={{ flex: 1 }}
              options={opcoes}
              value={escolhido}
              onChange={(e, v) => setEscolhido(v)}
              getOptionLabel={(o) => o?.name || ""}
              renderInput={(params) => (
                <TextField {...params} label="Adicionar participante" variant="outlined" size="small" />
              )}
            />
            <Button
              color="primary"
              variant="contained"
              disabled={!escolhido || salvando}
              onClick={adicionar}
            >
              Adicionar
            </Button>
          </div>
        ) : (
          !ativo && (
            <Typography variant="caption" color="textSecondary">
              Adicionar participantes está desligado nas Configurações.
            </Typography>
          )
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Fechar</Button>
      </DialogActions>
    </Dialog>
  );
};

export default TicketParticipantsModal;
