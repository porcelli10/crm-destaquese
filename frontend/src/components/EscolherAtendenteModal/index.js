import React, { useEffect, useMemo, useState } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import List from "@material-ui/core/List";
import ListItem from "@material-ui/core/ListItem";
import ListItemAvatar from "@material-ui/core/ListItemAvatar";
import ListItemText from "@material-ui/core/ListItemText";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import UserAvatar from "../UserAvatar";

const useStyles = makeStyles((theme) => ({
  lista: { maxHeight: 360, overflowY: "auto", padding: 0 },
  item: { borderRadius: 6 },
  voce: { color: theme.palette.text.secondary, fontSize: 12 },
  carregando: { display: "flex", justifyContent: "center", padding: 24 },
}));

/*
 * "Quem vai atender?" — aberto pelo botão Aceitar quando a empresa ligou
 * "Escolher o atendente ao aceitar" (Configurações › Opções).
 *
 * Existe para a loja com UM computador: o login do balcão fica aberto o dia
 * inteiro e quem responde varia. A escolha vira o dono do atendimento, e daí
 * em diante a resposta digitada naquela conversa sai com o nome dessa pessoa
 * (assinatura e selo de autoria).
 *
 * Um clique no nome JÁ ESCOLHE. É um passo a mais em cada aceite, e numa loja
 * movimentada ele se repete o dia inteiro: um segundo clique em "Confirmar"
 * seria atrito sem ganho — se escolher errado, o Transferir corrige.
 *
 * A lista é a INTEIRA (`/users/list`), não a paginada de 20: numa empresa
 * maior os mais antigos sumiriam sem aviso. Quem está logado aparece primeiro
 * — é a escolha mais comum mesmo aqui.
 */
const EscolherAtendenteModal = ({ open, padraoId, onEscolher, onCancelar }) => {
  const classes = useStyles();
  const [usuarios, setUsuarios] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const [busca, setBusca] = useState("");

  useEffect(() => {
    if (!open) return;
    let vivo = true;
    setBusca("");
    setCarregando(true);
    api
      .get("/users/list")
      .then(({ data }) => {
        if (vivo) setUsuarios(Array.isArray(data) ? data : []);
      })
      .catch((err) => vivo && toastError(err))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [open]);

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    return [...usuarios]
      .filter((u) => !termo || String(u.name || "").toLowerCase().includes(termo))
      .sort((a, b) => {
        if ((a.id === padraoId) !== (b.id === padraoId)) {
          return a.id === padraoId ? -1 : 1;
        }
        return String(a.name || "").localeCompare(String(b.name || ""), "pt-BR");
      });
  }, [usuarios, busca, padraoId]);

  return (
    <Dialog open={open} onClose={onCancelar} maxWidth="xs" fullWidth>
      <DialogTitle>Quem vai atender?</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="textSecondary" gutterBottom>
          O atendimento fica no nome de quem você escolher, e as respostas
          desta conversa saem assinadas por essa pessoa.
        </Typography>
        {usuarios.length > 6 && (
          <TextField
            autoFocus
            fullWidth
            size="small"
            variant="outlined"
            margin="dense"
            placeholder="Procurar pelo nome"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        )}
        {carregando ? (
          <div className={classes.carregando}>
            <CircularProgress size={24} />
          </div>
        ) : (
          <List className={classes.lista}>
            {visiveis.map((u) => (
              <ListItem
                key={u.id}
                button
                className={classes.item}
                selected={u.id === padraoId}
                onClick={() => onEscolher(u.id)}
              >
                <ListItemAvatar>
                  <UserAvatar user={u} size={32} />
                </ListItemAvatar>
                <ListItemText
                  primary={u.name}
                  secondary={
                    u.id === padraoId ? (
                      <span className={classes.voce}>login deste computador</span>
                    ) : null
                  }
                />
              </ListItem>
            ))}
            {!visiveis.length && (
              <Typography variant="body2" color="textSecondary">
                Ninguém com esse nome.
              </Typography>
            )}
          </List>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancelar}>Cancelar</Button>
      </DialogActions>
    </Dialog>
  );
};

export default EscolherAtendenteModal;
