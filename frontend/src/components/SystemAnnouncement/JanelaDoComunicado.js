import React from "react";
import { makeStyles } from "@material-ui/core/styles";
import Dialog from "@material-ui/core/Dialog";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import Typography from "@material-ui/core/Typography";
import { LuSparkles } from "react-icons/lu";
import ConteudoDoComunicado from "./ConteudoDoComunicado";

/*
 * A janela de um comunicado. Usada na abertura do painel, no sininho e na
 * pré-visualização da tela Comunicados — os três mostram exatamente a mesma
 * coisa, que é o que torna a pré-visualização confiável.
 */

const useStyles = makeStyles((theme) => ({
  papel: {
    borderTop: `4px solid ${theme.palette.primary.main}`,
    borderRadius: 12,
  },
  selo: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.palette.primary.main,
    marginBottom: theme.spacing(1),
  },
  titulo: {
    fontSize: 22,
    fontWeight: 800,
    lineHeight: 1.25,
    color: theme.palette.tinta || theme.palette.text.primary,
    marginBottom: theme.spacing(2),
  },
  rodape: {
    padding: theme.spacing(1, 3, 2.5),
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: theme.spacing(1),
  },
  contador: {
    fontSize: 12,
    color: theme.palette.tintaFraca || theme.palette.text.secondary,
  },
}));

const JanelaDoComunicado = ({
  comunicado,
  open,
  onFechar,
  onEntendi,
  onBotao,
  posicao,
  total,
  rotuloDoSelo = "Novidade no CRM",
  textoEntendi = "Entendi",
  textoFechar,
}) => {
  const classes = useStyles();
  if (!comunicado) return null;

  return (
    <Dialog
      open={open}
      onClose={onFechar}
      maxWidth="sm"
      fullWidth
      classes={{ paper: classes.papel }}
      aria-labelledby="comunicado-titulo"
    >
      <DialogContent style={{ paddingTop: 24 }}>
        <div className={classes.selo}>
          <LuSparkles size={14} /> {rotuloDoSelo}
        </div>
        <Typography id="comunicado-titulo" component="h2" className={classes.titulo}>
          {comunicado.title}
        </Typography>
        <ConteudoDoComunicado comunicado={comunicado} />
      </DialogContent>
      <DialogActions className={classes.rodape}>
        <span className={classes.contador}>
          {total > 1 ? `${posicao} de ${total}` : ""}
        </span>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {textoFechar && (
            <Button onClick={onFechar} color="primary">
              {textoFechar}
            </Button>
          )}
          {comunicado.ctaLabel && comunicado.ctaUrl && (
            <Button variant="outlined" color="primary" onClick={onBotao}>
              {comunicado.ctaLabel}
            </Button>
          )}
          {onEntendi && (
            <Button variant="contained" color="primary" onClick={onEntendi} autoFocus>
              {textoEntendi}
            </Button>
          )}
        </div>
      </DialogActions>
    </Dialog>
  );
};

export default JanelaDoComunicado;
