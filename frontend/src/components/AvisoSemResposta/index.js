import React, { useCallback, useContext, useEffect, useRef, useState } from "react";
import { useHistory } from "react-router-dom";
import useSound from "use-sound";
import { makeStyles } from "@material-ui/core/styles";
import {
  Badge,
  Button,
  Chip,
  IconButton,
  List,
  ListItem,
  ListItemText,
  Popover,
  Tooltip,
  Typography,
} from "@material-ui/core";
import SmsFailedOutlinedIcon from "@material-ui/icons/SmsFailedOutlined";

import api from "../../services/api";
import { AuthContext } from "../../context/Auth/AuthContext";
import { SocketContext } from "../../context/Socket/SocketContext";
import alertSound from "../../assets/chat_notify.mp3";

/*
 * Conversas sem resposta que NÃO estão com o agente de IA (2026-12-03).
 *
 * Contador vermelho na barra superior + som. O som toca quando entra uma
 * conversa nova na lista e repete de tempos em tempos enquanto ela não
 * estiver vazia (a empresa escolhe o intervalo em Configurações). Quem decide
 * o que entra é o servidor (GET /tickets/sem-resposta): só a empresa que ligou
 * a opção, as conversas do usuário e as sem dono.
 *
 * Silenciar vale 30 min, só nesta aba do navegador: é para quem está numa
 * ligação, não para desligar o aviso — isso é da empresa.
 */

const INTERVALO_CONSULTA = 60 * 1000;
const ESPERA_DEPOIS_DE_EVENTO = 4 * 1000;
const SILENCIO_MS = 30 * 60 * 1000;
const CHAVE_SILENCIO = "avisoSemRespostaSilencioAte";

const ROTULO_MOTIVO = {
  equipe: "Equipe",
  suporte: "Suporte",
  ia_pausada: "IA pausada",
  sem_agente: "Fila",
};

const useStyles = makeStyles((theme) => ({
  "@keyframes pulsar": {
    "0%": { transform: "scale(1)" },
    "50%": { transform: "scale(1.15)" },
    "100%": { transform: "scale(1)" },
  },
  ativo: {
    color: theme.palette.error.main,
    animation: "$pulsar 1.6s ease-in-out infinite",
  },
  papel: {
    width: 380,
    maxWidth: "calc(100vw - 32px)",
    maxHeight: 480,
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  cabecalho: {
    padding: theme.spacing(1.5, 2, 1),
    borderBottom: `1px solid ${theme.palette.divider}`,
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: theme.spacing(1),
  },
  linha: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
  },
  chip: {
    height: 20,
    fontSize: 11,
  },
  tempo: {
    color: theme.palette.error.main,
    fontWeight: 600,
    whiteSpace: "nowrap",
  },
  previa: {
    display: "-webkit-box",
    WebkitLineClamp: 1,
    WebkitBoxOrient: "vertical",
    overflow: "hidden",
  },
}));

const silenciadoAte = () => {
  try {
    return Number(sessionStorage.getItem(CHAVE_SILENCIO)) || 0;
  } catch {
    return 0;
  }
};

const esperaPorExtenso = (desde, agora) => {
  const min = Math.max(0, Math.floor((agora - new Date(desde).getTime()) / 60000));
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  const resto = min % 60;
  return resto ? `há ${h}h ${resto}min` : `há ${h}h`;
};

const AvisoSemResposta = ({ volume }) => {
  const classes = useStyles();
  const history = useHistory();
  const { user } = useContext(AuthContext);
  const userId = user?.id;
  const companyId = user?.companyId;
  const socketManager = useContext(SocketContext);
  const botao = useRef(null);

  const [dados, setDados] = useState(null);
  const [aberto, setAberto] = useState(false);
  const [agora, setAgora] = useState(Date.now());
  const [silencio, setSilencio] = useState(silenciadoAte());

  const [play] = useSound(alertSound, { volume: Number(volume) || 1 });
  const somRef = useRef(play);
  somRef.current = play;

  const vistosRef = useRef(null); // ids da consulta anterior; null = primeira consulta
  const ultimoSomRef = useRef(0);
  const dadosRef = useRef(null);
  dadosRef.current = dados;

  const tocar = useCallback(() => {
    if (silenciadoAte() > Date.now()) return;
    ultimoSomRef.current = Date.now();
    try {
      somRef.current();
    } catch {
      /* som é cortesia: navegador que bloqueia autoplay não derruba o aviso */
    }
  }, []);

  const avisarNoSistema = useCallback((novas) => {
    if (document.visibilityState === "visible") return;
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    try {
      const primeira = novas[0];
      const n = new Notification(
        novas.length === 1 ? "Conversa sem resposta" : `${novas.length} conversas sem resposta`,
        { body: primeira ? `${primeira.contato}: ${primeira.ultimaMensagem || ""}` : "", tag: "avisoSemResposta" }
      );
      n.onclick = () => {
        window.focus();
        if (primeira?.uuid) history.push(`/tickets/${primeira.uuid}`);
        n.close();
      };
    } catch {
      /* cortesia */
    }
  }, [history]);

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get("/tickets/sem-resposta");
      setDados(data);
      const conversas = data?.ativo ? data.conversas || [] : [];
      const anteriores = vistosRef.current;
      const novas = anteriores ? conversas.filter((c) => !anteriores.has(c.ticketId)) : conversas;
      vistosRef.current = new Set(conversas.map((c) => c.ticketId));
      if (novas.length) {
        tocar();
        avisarNoSistema(novas);
      }
    } catch {
      // Aviso é cortesia: falhar não pode atrapalhar o painel.
    }
  }, [tocar, avisarNoSistema]);

  // Consulta de minuto em minuto, e ao voltar para a aba.
  useEffect(() => {
    if (!userId) return undefined;
    carregar();
    const relogio = setInterval(carregar, INTERVALO_CONSULTA);
    const aoVoltar = () => {
      if (document.visibilityState === "visible") carregar();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      clearInterval(relogio);
      document.removeEventListener("visibilitychange", aoVoltar);
    };
  }, [userId, carregar]);

  // Mensagem nova ou atendimento que muda: consulta de novo, agrupando a rajada.
  useEffect(() => {
    if (!companyId) return undefined;
    const socket = socketManager.getSocket(companyId);
    if (!socket) return undefined;
    let espera = null;
    const agendar = () => {
      if (!dadosRef.current?.ativo) return;
      clearTimeout(espera);
      espera = setTimeout(carregar, ESPERA_DEPOIS_DE_EVENTO);
    };
    const aoMensagem = (data) => {
      if (data?.action === "create") agendar();
    };
    const aoTicket = () => agendar();
    socket.on(`company-${companyId}-appMessage`, aoMensagem);
    socket.on(`company-${companyId}-ticket`, aoTicket);
    return () => {
      clearTimeout(espera);
      socket.off(`company-${companyId}-appMessage`, aoMensagem);
      socket.off(`company-${companyId}-ticket`, aoTicket);
    };
  }, [companyId, socketManager, carregar]);

  // Relógio da tela (o "há X min") e a repetição do som.
  useEffect(() => {
    const relogio = setInterval(() => {
      const t = Date.now();
      setAgora(t);
      const d = dadosRef.current;
      const repetir = Number(d?.repetirMinutos) || 0;
      if (d?.ativo && d.conversas?.length && repetir > 0 && t - ultimoSomRef.current >= repetir * 60000) {
        tocar();
      }
    }, 15 * 1000);
    return () => clearInterval(relogio);
  }, [tocar]);

  if (!dados?.ativo || !dados.conversas?.length) return null;

  const total = dados.conversas.length;
  const rotulo = total === 1 ? "1 conversa sem resposta" : `${total} conversas sem resposta`;
  const silenciado = silencio > agora;

  const abrir = (c) => {
    setAberto(false);
    history.push(`/tickets/${c.uuid}`);
  };

  const alternarSilencio = () => {
    const ate = silenciado ? 0 : Date.now() + SILENCIO_MS;
    try {
      sessionStorage.setItem(CHAVE_SILENCIO, String(ate));
    } catch {
      /* sem armazenamento, o silêncio dura até recarregar */
    }
    setSilencio(ate);
  };

  return (
    <>
      <Tooltip title={rotulo}>
        <IconButton
          ref={botao}
          color="inherit"
          aria-label={rotulo}
          onClick={() => setAberto((v) => !v)}
        >
          <Badge badgeContent={total} color="error" max={99}>
            <SmsFailedOutlinedIcon className={classes.ativo} />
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
          <div>
            <Typography variant="subtitle2">Conversas sem resposta</Typography>
            <Typography variant="caption" color="textSecondary">
              Cliente esperando há {dados.prazoMinutos} min ou mais, sem o agente de IA.
            </Typography>
          </div>
          <Button size="small" onClick={alternarSilencio}>
            {silenciado ? "Reativar som" : "Silenciar 30 min"}
          </Button>
        </div>
        <List dense disablePadding>
          {dados.conversas.map((c) => (
            <ListItem key={c.ticketId} button divider onClick={() => abrir(c)}>
              <ListItemText
                disableTypography
                primary={
                  <div className={classes.linha}>
                    <Typography variant="body2" noWrap style={{ flex: 1, fontWeight: 600 }}>
                      {c.contato}
                    </Typography>
                    <Chip size="small" variant="outlined" className={classes.chip} label={ROTULO_MOTIVO[c.motivo] || c.motivo} />
                    <Typography variant="caption" className={classes.tempo}>
                      {esperaPorExtenso(c.esperandoDesde, agora)}
                    </Typography>
                  </div>
                }
                secondary={
                  <Typography variant="caption" color="textSecondary" className={classes.previa}>
                    {c.ultimaMensagem || "Mídia"}
                  </Typography>
                }
              />
            </ListItem>
          ))}
        </List>
      </Popover>
    </>
  );
};

export default AvisoSemResposta;
