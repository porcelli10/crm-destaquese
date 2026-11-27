import React, { useCallback, useContext, useEffect, useState } from "react";
import { useHistory } from "react-router-dom";
import { makeStyles } from "@material-ui/core/styles";
import Popover from "@material-ui/core/Popover";
import { Badge, IconButton, List, ListItem, ListItemText, Tooltip, Typography } from "@material-ui/core";
import { LuSparkles } from "react-icons/lu";
import moment from "moment";
import api from "../../services/api";
import { SocketContext } from "../../context/Socket/SocketContext";
import JanelaDoComunicado from "../SystemAnnouncement/JanelaDoComunicado";

/*
 * O sininho de novidades: todos os comunicados aprovados para este usuário,
 * para reler o que já apareceu na janela de abertura. O ponto acende quando
 * há comunicado mais novo que a última vez que o sininho foi aberto.
 */

const CHAVE_VISTO = "comunicadosSininhoAbertoEm";

const useStyles = makeStyles((theme) => ({
  lista: { minWidth: 320, maxWidth: 380, maxHeight: 420, overflowY: "auto", ...theme.scrollbarStyles },
  item: {
    borderBottom: `1px solid ${theme.palette.borda || theme.palette.divider}`,
    alignItems: "flex-start",
  },
  data: { fontSize: 12, color: theme.palette.tintaFraca || theme.palette.text.secondary },
  vazio: { padding: theme.spacing(2), color: theme.palette.tintaSuave || theme.palette.text.secondary },
}));

const resumo = (texto) => {
  const limpo = String(texto || "").replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
  return limpo.length > 110 ? `${limpo.slice(0, 110)}…` : limpo;
};

export default function AnnouncementsPopover() {
  const classes = useStyles();
  const history = useHistory();
  const socketManager = useContext(SocketContext);
  const [anchorEl, setAnchorEl] = useState(null);
  const [itens, setItens] = useState([]);
  const [aberto, setAberto] = useState(null);
  const [abertoEm, setAbertoEm] = useState(() => {
    try {
      return Number(localStorage.getItem(CHAVE_VISTO) || 0);
    } catch {
      return 0;
    }
  });

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get("/announcements/history");
      setItens(Array.isArray(data) ? data : []);
    } catch {
      /* sininho é cortesia */
    }
  }, []);

  useEffect(() => {
    carregar();
  }, [carregar]);

  useEffect(() => {
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);
    if (!socket) return undefined;
    const aoMudar = () => carregar();
    socket.on("system-announcement", aoMudar);
    return () => socket.off("system-announcement", aoMudar);
  }, [socketManager, carregar]);

  const temNovo = itens.some(
    (i) => new Date(i.publishedAt || i.createdAt).getTime() > abertoEm
  );

  const abrir = (e) => {
    setAnchorEl(e.currentTarget);
    const agora = Date.now();
    setAbertoEm(agora);
    try {
      localStorage.setItem(CHAVE_VISTO, String(agora));
    } catch {
      /* ok */
    }
  };

  const botao = () => {
    const url = aberto?.ctaUrl;
    if (aberto) api.post(`/announcements/${aberto.id}/seen`, { clickedCta: true }).catch(() => undefined);
    setAberto(null);
    if (!url) return;
    if (url.startsWith("/")) history.push(url);
    else window.open(url, "_blank", "noopener,noreferrer");
  };

  return (
    <div>
      <JanelaDoComunicado
        comunicado={aberto}
        open={Boolean(aberto)}
        onFechar={() => setAberto(null)}
        onEntendi={() => setAberto(null)}
        onBotao={botao}
        textoEntendi="Fechar"
      />
      <Tooltip title="Novidades do CRM">
        <IconButton aria-label="Novidades do CRM" onClick={abrir} color="inherit">
          <Badge color="secondary" variant="dot" invisible={!temNovo}>
            <LuSparkles size={20} />
          </Badge>
        </IconButton>
      </Tooltip>
      <Popover
        open={Boolean(anchorEl)}
        anchorEl={anchorEl}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "center" }}
        transformOrigin={{ vertical: "top", horizontal: "center" }}
      >
        <List className={classes.lista} disablePadding>
          {itens.map((item) => (
            <ListItem
              key={item.id}
              button
              className={classes.item}
              onClick={() => {
                setAberto(item);
                setAnchorEl(null);
              }}
            >
              <ListItemText
                primary={<strong>{item.title}</strong>}
                secondary={
                  <>
                    <Typography component="span" className={classes.data}>
                      {moment(item.publishedAt || item.createdAt).format("DD/MM/YYYY")}
                    </Typography>
                    <br />
                    <Typography component="span" variant="body2">
                      {resumo(item.text)}
                    </Typography>
                  </>
                }
              />
            </ListItem>
          ))}
          {itens.length === 0 && (
            <div className={classes.vazio}>Nenhuma novidade por enquanto.</div>
          )}
        </List>
      </Popover>
    </div>
  );
}
