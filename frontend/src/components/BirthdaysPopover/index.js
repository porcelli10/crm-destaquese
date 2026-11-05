import React, { useCallback, useContext, useEffect, useRef, useState } from "react";
import { useHistory } from "react-router-dom";
import { makeStyles } from "@material-ui/core/styles";
import {
  Badge,
  Button,
  IconButton,
  List,
  ListItem,
  ListItemText,
  Popover,
  Tooltip,
  Typography,
} from "@material-ui/core";
import CakeOutlinedIcon from "@material-ui/icons/CakeOutlined";

import api from "../../services/api";
import { AuthContext } from "../../context/Auth/AuthContext";

/*
 * Aniversariantes do dia, na barra superior (2026-11-06).
 *
 * O ícone só aparece quando HÁ aniversariante: um bolo com zero todo dia vira
 * enfeite que se aprende a ignorar. A lista abre sozinha uma vez por dia, por
 * usuário (a escolha fica no navegador); depois, só no clique.
 *
 * Quem decide "hoje" é o servidor, no dia civil do Brasil — o relógio do
 * navegador pode estar em outro fuso.
 */

const INTERVALO = 30 * 60 * 1000;

const useStyles = makeStyles((theme) => ({
  papel: {
    width: 340,
    maxWidth: "calc(100vw - 32px)",
    maxHeight: 440,
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  cabecalho: {
    padding: theme.spacing(1.5, 2, 1),
    borderBottom: `1px solid ${theme.palette.divider}`,
  },
  item: {
    alignItems: "flex-start",
    gap: theme.spacing(1),
  },
  acao: {
    flexShrink: 0,
    marginTop: 4,
  },
}));

const chaveDoAviso = (userId) => `aniversariantesAvisados:${userId}`;

const lerAvisado = (userId) => {
  try {
    return localStorage.getItem(chaveDoAviso(userId));
  } catch {
    return null;
  }
};

const gravarAvisado = (userId, dia) => {
  try {
    localStorage.setItem(chaveDoAviso(userId), dia);
  } catch {
    // Sem armazenamento, a lista só abre no clique.
  }
};

const BirthdaysPopover = () => {
  const classes = useStyles();
  const history = useHistory();
  const { user } = useContext(AuthContext);
  const botao = useRef(null);
  const [dados, setDados] = useState(null);
  const [aberto, setAberto] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get("/contacts/birthdays-today");
      setDados(data);
      if (data?.total > 0 && user?.id && lerAvisado(user.id) !== data.dia) {
        gravarAvisado(user.id, data.dia);
        setAberto(true);
      }
    } catch {
      // Aviso é cortesia: falhar não pode atrapalhar o painel.
    }
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return undefined;
    carregar();
    const relogio = setInterval(carregar, INTERVALO);
    const aoVoltar = () => {
      if (document.visibilityState === "visible") carregar();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      clearInterval(relogio);
      document.removeEventListener("visibilitychange", aoVoltar);
    };
  }, [user?.id, carregar]);

  if (!dados?.total) return null;

  const abrir = (a) => {
    setAberto(false);
    if (a.ticketUuid) history.push(`/tickets/${a.ticketUuid}`);
    else if (a.serviceOrderId) history.push(`/service-orders?os=${a.serviceOrderId}`);
  };

  const rotulo =
    dados.total === 1 ? "1 aniversariante hoje" : `${dados.total} aniversariantes hoje`;

  return (
    <>
      <Tooltip title={rotulo}>
        <IconButton
          ref={botao}
          color="inherit"
          aria-label={rotulo}
          onClick={() => setAberto((v) => !v)}
        >
          <Badge badgeContent={dados.total} color="secondary" max={99}>
            <CakeOutlinedIcon />
          </Badge>
        </IconButton>
      </Tooltip>
      <Popover
        open={aberto}
        anchorEl={botao.current}
        onClose={() => setAberto(false)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        classes={{ paper: classes.papel }}
      >
        <div className={classes.cabecalho}>
          <Typography variant="subtitle2">Aniversariantes de hoje</Typography>
          <Typography variant="caption" color="textSecondary">
            Clientes do CRM e das O.S. com data de nascimento cadastrada.
          </Typography>
        </div>
        <List dense disablePadding>
          {dados.aniversariantes.map((a) => {
            const detalhes = [
              a.idade ? `faz ${a.idade} anos` : null,
              a.telefone,
              a.tipo === "os" && a.serviceOrderNumber
                ? `O.S. nº ${a.serviceOrderNumber}`
                : null,
              a.felicitadoEsteAno ? "mensagem automática já enviada" : null,
            ]
              .filter(Boolean)
              .join(" · ");
            const podeAbrir = a.ticketUuid || a.serviceOrderId;
            return (
              <ListItem
                key={`${a.tipo}-${a.contactId || a.serviceOrderId}`}
                className={classes.item}
                divider
              >
                <ListItemText primary={a.nome} secondary={detalhes} />
                {podeAbrir && (
                  <Button
                    size="small"
                    color="primary"
                    className={classes.acao}
                    onClick={() => abrir(a)}
                  >
                    {a.ticketUuid ? "Conversa" : "Ver O.S."}
                  </Button>
                )}
              </ListItem>
            );
          })}
        </List>
      </Popover>
    </>
  );
};

export default BirthdaysPopover;
