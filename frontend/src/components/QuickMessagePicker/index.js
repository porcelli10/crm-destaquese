import React, { useEffect, useMemo, useState } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import InputAdornment from "@material-ui/core/InputAdornment";
import List from "@material-ui/core/List";
import ListItem from "@material-ui/core/ListItem";
import ListItemText from "@material-ui/core/ListItemText";
import ListSubheader from "@material-ui/core/ListSubheader";
import Typography from "@material-ui/core/Typography";
import SearchIcon from "@material-ui/icons/Search";
import AttachFileIcon from "@material-ui/icons/AttachFile";
import { makeStyles } from "@material-ui/core/styles";

import { casaComBusca } from "../../helpers/buscaNaLista";

const useStyles = makeStyles((theme) => ({
  busca: { marginBottom: theme.spacing(1) },
  subheader: {
    background: theme.palette.background.paper,
    lineHeight: "32px",
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 1,
  },
  texto: {
    whiteSpace: "pre-wrap",
    display: "-webkit-box",
    WebkitLineClamp: 3,
    WebkitBoxOrient: "vertical",
    overflow: "hidden",
  },
  vazio: {
    padding: theme.spacing(3),
    textAlign: "center",
    color: theme.palette.text.secondary,
  },
}));

/**
 * Respostas rápidas com campo de busca, aberto pelo botão de raio da conversa.
 *
 * O "/" no campo continua valendo e filtra pelo ATALHO (é para quem sabe o
 * atalho de cor). Aqui a busca é para quem NÃO sabe: casa também pelo texto
 * da resposta e pela categoria, palavra a palavra e sem acento.
 *
 * Recebe a lista já carregada pelo campo de mensagem (`options`) e devolve a
 * escolhida em `onEscolher` — quem insere no campo, ou sobe a mídia, continua
 * sendo o mesmo caminho do "/".
 */
const QuickMessagePicker = ({ open, onClose, options, onEscolher }) => {
  const classes = useStyles();
  const [busca, setBusca] = useState("");

  useEffect(() => {
    if (open) setBusca("");
  }, [open]);

  const visiveis = useMemo(
    () =>
      (options || []).filter((o) =>
        casaComBusca(busca, [o.shortcode, o.value, o.categoria])
      ),
    [options, busca]
  );

  // A lista já chega ordenada por categoria (ver MessageInputCustom); só
  // desenha o cabeçalho quando a categoria muda e existe alguma de verdade.
  const temCategoria = visiveis.some((o) => o.categoria !== "Sem categoria");

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth scroll="paper">
      <DialogTitle>Respostas rápidas</DialogTitle>
      <DialogContent dividers>
        <TextField
          className={classes.busca}
          variant="outlined"
          size="small"
          fullWidth
          autoFocus
          placeholder="Buscar por atalho, texto ou categoria"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" color="disabled" />
              </InputAdornment>
            ),
          }}
        />
        {!options?.length ? (
          <Typography className={classes.vazio}>
            Nenhuma resposta rápida cadastrada. Crie em Atendimento › Respostas rápidas.
          </Typography>
        ) : visiveis.length === 0 ? (
          <Typography className={classes.vazio}>
            Nenhuma resposta rápida com "{busca.trim()}".
          </Typography>
        ) : (
          <List dense disablePadding>
            {visiveis.map((o, i) => {
              const cabecalho =
                temCategoria && (i === 0 || visiveis[i - 1].categoria !== o.categoria);
              return (
                <React.Fragment key={`${o.shortcode}_${i}`}>
                  {cabecalho && (
                    <ListSubheader className={classes.subheader} disableSticky>
                      {o.categoria}
                    </ListSubheader>
                  )}
                  <ListItem button divider onClick={() => onEscolher(o)}>
                    <ListItemText
                      primary={
                        <span>
                          <b>/{o.shortcode}</b>
                          {o.mediaPath && (
                            <AttachFileIcon
                              fontSize="inherit"
                              style={{ marginLeft: 6, verticalAlign: "middle" }}
                              titleAccess="Com anexo"
                            />
                          )}
                        </span>
                      }
                      secondary={<span className={classes.texto}>{o.value}</span>}
                    />
                  </ListItem>
                </React.Fragment>
              );
            })}
          </List>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="secondary">
          Fechar
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default QuickMessagePicker;
