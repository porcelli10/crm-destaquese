import React, { useState } from "react";
import { Button, Paper, Typography, makeStyles } from "@material-ui/core";
import VisibilityOutlinedIcon from "@material-ui/icons/VisibilityOutlined";

import { lerVisita } from "../../helpers/tokenDaSessao";
import { voltarDaVisita } from "../../helpers/visitaEmpresa";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
  faixa: {
    position: "fixed",
    bottom: theme.spacing(2),
    left: "50%",
    transform: "translateX(-50%)",
    zIndex: theme.zIndex.snackbar,
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1.5),
    padding: theme.spacing(0.75, 1.5),
    maxWidth: "calc(100vw - 32px)",
    backgroundColor: theme.palette.primary.main,
    color: theme.palette.primary.contrastText,
    borderRadius: 999,
  },
  botao: {
    color: "inherit",
    borderColor: "currentColor",
    whiteSpace: "nowrap",
  },
}));

/**
 * Faixa fixa de uma visita de super-admin a outra empresa (somente leitura).
 * Fica à vista o tempo todo: quem olha o painel de um cliente precisa saber, a
 * cada tela, que não é a própria empresa — e que dali nada se altera.
 */
const VisitaBanner = () => {
  const classes = useStyles();
  const [saindo, setSaindo] = useState(false);
  const visita = lerVisita();

  if (!visita) return null;

  const voltar = async () => {
    setSaindo(true);
    try {
      await voltarDaVisita();
    } catch (err) {
      toastError(err);
      setSaindo(false);
    }
  };

  return (
    <Paper
      elevation={6}
      className={classes.faixa}
      role="status"
      // Com edição a faixa fica laranja: aqui o que se faz altera o cliente.
      style={visita.edicao ? { backgroundColor: "#B26A00", color: "#FFFFFF" } : undefined}
    >
      <VisibilityOutlinedIcon fontSize="small" />
      <Typography variant="body2" noWrap>
        Visitando <strong>{visita.name}</strong> (empresa {visita.id})
        {visita.email ? (
          <>
            {" "}
            · login <strong>{visita.email}</strong>
          </>
        ) : null}{" "}
        {visita.edicao ? "— com edição (agindo como o admin)" : "— somente leitura"}
      </Typography>
      <Button
        size="small"
        variant="outlined"
        className={classes.botao}
        onClick={voltar}
        disabled={saindo}
      >
        Voltar
      </Button>
    </Paper>
  );
};

export default VisitaBanner;
