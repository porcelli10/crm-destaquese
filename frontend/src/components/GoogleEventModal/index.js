import React from "react";
import moment from "moment";

import Button from "@material-ui/core/Button";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import Divider from "@material-ui/core/Divider";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";
import OpenInNewOutlinedIcon from "@material-ui/icons/OpenInNewOutlined";

const useStyles = makeStyles((theme) => ({
  rotulo: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "1.2px",
    textTransform: "uppercase",
    color: "#999",
    marginTop: theme.spacing(2),
    marginBottom: 2,
  },
  valor: {
    fontSize: 14,
    color: "#3A3A42",
  },
  descricao: {
    fontSize: 14,
    color: "#3A3A42",
    // O texto vem do Google com quebras de linha próprias; sem isto vira um
    // parágrafo só.
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  },
  participante: {
    fontSize: 14,
    color: "#3A3A42",
    display: "flex",
    justifyContent: "space-between",
    gap: 12,
    padding: "2px 0",
  },
  resposta: {
    fontSize: 12,
    color: "#6B6B72",
    whiteSpace: "nowrap",
  },
  vazio: {
    fontSize: 14,
    color: "#6B6B72",
    fontStyle: "italic",
  },
}));

const RESPOSTAS = {
  accepted: "Confirmou",
  declined: "Recusou",
  tentative: "Talvez",
  needsAction: "Sem resposta",
};

/**
 * No Google, o fim de um evento de DIA INTEIRO é exclusivo: um evento de um dia
 * só vem com `end` no dia seguinte. Mostrar o valor cru diria "3 a 4 de agosto"
 * para um compromisso que dura um dia.
 */
export const fimRealDeDiaInteiro = (fim) =>
  moment(fim).subtract(1, "day");

const formatarPeriodo = (evento) => {
  const inicio = moment(evento.start);
  const fim = moment(evento.end);

  if (evento.allDay) {
    const fimReal = fimRealDeDiaInteiro(fim);
    if (fimReal.isSameOrBefore(inicio, "day")) {
      return `${inicio.format("DD/MM/YYYY")} · dia inteiro`;
    }
    return `${inicio.format("DD/MM/YYYY")} a ${fimReal.format(
      "DD/MM/YYYY"
    )} · dia inteiro`;
  }

  if (inicio.isSame(fim, "day")) {
    return `${inicio.format("DD/MM/YYYY")} · ${inicio.format(
      "HH:mm"
    )} às ${fim.format("HH:mm")}`;
  }

  return `${inicio.format("DD/MM/YYYY HH:mm")} até ${fim.format(
    "DD/MM/YYYY HH:mm"
  )}`;
};

const Campo = ({ rotulo, children, classes }) => (
  <>
    <Typography className={classes.rotulo}>{rotulo}</Typography>
    {children}
  </>
);

/**
 * Detalhe de um compromisso da agenda do Google. Somente leitura — editar é na
 * agenda, e o botão leva direto ao evento lá.
 */
const GoogleEventModal = ({ open, evento, onClose }) => {
  const classes = useStyles();

  if (!evento) return null;

  const participantes = evento.participantes || [];

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth scroll="paper">
      <DialogTitle>{evento.title}</DialogTitle>
      <DialogContent dividers>
        <Campo rotulo="Quando" classes={classes}>
          <Typography className={classes.valor}>
            {formatarPeriodo(evento)}
          </Typography>
        </Campo>

        {evento.location && (
          <Campo rotulo="Local" classes={classes}>
            <Typography className={classes.valor}>{evento.location}</Typography>
          </Campo>
        )}

        <Campo rotulo="Descrição" classes={classes}>
          {evento.descricao ? (
            <Typography className={classes.descricao}>
              {evento.descricao}
            </Typography>
          ) : (
            <Typography className={classes.vazio}>
              Este compromisso não tem descrição.
            </Typography>
          )}
        </Campo>

        {evento.organizador && (
          <Campo rotulo="Organizador" classes={classes}>
            <Typography className={classes.valor}>
              {evento.organizador}
            </Typography>
          </Campo>
        )}

        {participantes.length > 0 && (
          <Campo
            rotulo={`Participantes (${participantes.length})`}
            classes={classes}
          >
            <Divider />
            {participantes.map((p, i) => (
              <div
                className={classes.participante}
                key={p.email || p.nome || i}
              >
                <span>{p.nome || p.email}</span>
                <span className={classes.resposta}>
                  {RESPOSTAS[p.resposta] || ""}
                </span>
              </div>
            ))}
          </Campo>
        )}
      </DialogContent>
      <DialogActions>
        {evento.htmlLink && (
          <Button
            color="primary"
            variant="outlined"
            startIcon={<OpenInNewOutlinedIcon />}
            href={evento.htmlLink}
            target="_blank"
            // `noopener` não é opcional aqui: sem ele a aba aberta ganha acesso
            // a `window.opener` e pode redirecionar o CRM.
            rel="noopener noreferrer"
          >
            Abrir no Google Agenda
          </Button>
        )}
        <Button onClick={onClose} color="primary" variant="contained">
          Fechar
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default GoogleEventModal;
