import React, { useContext, useEffect, useRef, useState } from "react";
import { useHistory } from "react-router-dom";
import useSound from "use-sound";

import Button from "@material-ui/core/Button";
import IconButton from "@material-ui/core/IconButton";
import Snackbar from "@material-ui/core/Snackbar";
import SnackbarContent from "@material-ui/core/SnackbarContent";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import CloseOutlinedIcon from "@material-ui/icons/CloseOutlined";
import PersonAddOutlinedIcon from "@material-ui/icons/PersonAddOutlined";
import HeadsetMicOutlinedIcon from "@material-ui/icons/HeadsetMicOutlined";

import alertSound from "../../assets/sound.mp3";
import { AuthContext } from "../../context/Auth/AuthContext";
import { SocketContext } from "../../context/Socket/SocketContext";

/**
 * O popup de "atendimento atribuído a você".
 *
 * Escuta `company-<id>-ticketAssigned`, que o backend emite SÓ para a sala
 * `user-<id>` de quem recebeu o atendimento — nem a lista nem as outras telas
 * veem este evento.
 *
 * ## Por que uma faixa, e não um diálogo
 *
 * Quem recebe um atendimento quase sempre está no meio de outra conversa. Um
 * modal no centro obrigaria a fechar antes de terminar a frase que estava
 * digitando, e dois seguidos empilhariam um sobre o outro. A faixa avisa,
 * oferece o atalho e sai sozinha — e quem estiver com a aba em segundo plano
 * recebe a notificação do sistema, que é onde a pessoa de fato está olhando.
 */
const TEMPO_NA_TELA = 12000;

const useStyles = makeStyles((theme) => ({
  /*
   * Canto superior direito, logo ABAIXO da barra.
   *
   * O `z-index` do Snackbar (1400) é maior que o da AppBar, então no topo puro
   * ele cobriria os ícones do canto — notificações, chat e o menu do perfil —
   * por 12 segundos. A barra usa `Toolbar variant="dense"` (48px), e os 8px de
   * folga são a margem que o próprio MUI já usa nas bordas.
   */
  posicao: {
    top: 56,
  },
  conteudo: {
    backgroundColor: theme.palette.superficie,
    color: theme.palette.tinta,
    border: `1px solid ${theme.palette.bordaForte}`,
    borderLeft: `3px solid ${theme.palette.primary.main}`,
    boxShadow: "0 6px 24px rgba(0,0,0,0.18)",
    alignItems: "flex-start",
  },
  mensagem: {
    display: "flex",
    gap: theme.spacing(1.5),
    alignItems: "flex-start",
    padding: 0,
  },
  icone: {
    color: theme.palette.primary.main,
    marginTop: 2,
  },
  titulo: {
    fontWeight: 700,
    fontSize: "0.875rem",
    lineHeight: 1.3,
  },
  contato: {
    fontSize: "0.875rem",
    lineHeight: 1.4,
    marginTop: 2,
  },
  origem: {
    fontSize: "0.75rem",
    lineHeight: 1.4,
    color: theme.palette.tintaSuave,
    marginTop: 2,
  },
  acoes: {
    paddingLeft: theme.spacing(1),
  },
}));

const TicketAssignedAlert = ({ volume }) => {
  const classes = useStyles();
  const history = useHistory();
  const { user } = useContext(AuthContext);
  const socketManager = useContext(SocketContext);

  // Fila, e não um aviso só: dois atendimentos podem cair na mesma pessoa em
  // segundos, e sobrescrever faria o primeiro sumir sem ninguém ter visto.
  const [fila, setFila] = useState([]);
  const atual = fila[0];

  const [play] = useSound(alertSound, { volume: Number(volume) || 1 });
  const somRef = useRef();
  somRef.current = play;

  // O id sai para uma variável ANTES do array de dependências: `user?.id` ali
  // não é checável estaticamente e o lint avisa. Mesma armadilha já anotada no
  // KanbanChatDrawer, na Agenda e no botão Aceitar.
  const usuarioAtual = user?.id;

  useEffect(() => {
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }
  }, []);

  useEffect(() => {
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);
    if (!socket) return undefined;

    /*
     * Um enfileirador para os DOIS avisos.
     *
     * Dois componentes, cada um com a propria faixa, empilhariam duas caixas
     * na mesma tela — e a segunda taparia a primeira. Com uma fila so, o
     * segundo aviso espera o primeiro ser fechado, que e o comportamento que
     * a fila ja existia para dar.
     */
    const enfileirar = (tipo) => (data) => {
      if (!data?.ticketId) return;

      /*
       * O aviso de SUPORTE vai para a empresa inteira, entao ele volta
       * tambem para quem moveu o card. Ninguem precisa ser avisado do
       * clique que acabou de dar — mesma regra do aviso de atribuicao, que
       * nao avisa quem fez a acao.
       */
      if (tipo === "suporte" && data.movedBy && Number(data.movedBy) === Number(usuarioAtual)) {
        return;
      }

      const aviso = { ...data, tipo };
      setFila((anterior) =>
        anterior.some((a) => a.ticketId === data.ticketId && a.tipo === tipo)
          ? anterior
          : [...anterior, aviso]
      );

      try {
        somRef.current();
      } catch (e) {
        /* som é cortesia: navegador que bloqueia autoplay não pode derrubar o aviso */
      }

      /*
       * A notificação do sistema só sai com a aba em segundo plano. Com a aba
       * visível a faixa já está na frente da pessoa, e disparar as duas
       * transformaria uma atribuição em dois avisos para a mesma coisa.
       */
      if (
        document.visibilityState !== "visible" &&
        "Notification" in window &&
        Notification.permission === "granted"
      ) {
        const aviso = new Notification(
          tipo === "suporte"
            ? "Atendimento aguardando no Suporte"
            : "Atendimento atribuído a você",
          {
          body: data.contactName || "Novo atendimento",
          tag: `ticket-${tipo}-${data.ticketId}`,
          renotify: true,
        });
        aviso.onclick = () => {
          window.focus();
          if (data.uuid) history.push(`/tickets/${data.uuid}`);
          aviso.close();
        };
      }
    };

    const aoAtribuir = enfileirar("atribuicao");
    const aoSuporte = enfileirar("suporte");

    socket.on(`company-${companyId}-ticketAssigned`, aoAtribuir);
    socket.on(`company-${companyId}-ticketSupport`, aoSuporte);

    return () => {
      socket.off(`company-${companyId}-ticketAssigned`, aoAtribuir);
      socket.off(`company-${companyId}-ticketSupport`, aoSuporte);
    };
    // `history` é estável no react-router v5; entra na lista só para o lint.
  }, [socketManager, usuarioAtual, history]);

  const fechar = () => setFila((anterior) => anterior.slice(1));

  const abrir = () => {
    if (atual?.uuid) history.push(`/tickets/${atual.uuid}`);
    fechar();
  };

  if (!atual) return null;

  const ehSuporte = atual.tipo === "suporte";

  const linhaDoContato = [atual.contactName, atual.connectionName]
    .filter(Boolean)
    .join(" · ");

  return (
    <Snackbar
      open
      anchorOrigin={{ vertical: "top", horizontal: "right" }}
      className={classes.posicao}
      autoHideDuration={TEMPO_NA_TELA}
      onClose={(evento, motivo) => {
        // Clique fora não fecha: a pessoa perderia o aviso ao voltar a digitar.
        if (motivo === "clickaway") return;
        fechar();
      }}
      key={`${atual.tipo}-${atual.ticketId}`}
    >
      <SnackbarContent
        className={classes.conteudo}
        message={
          <div className={classes.mensagem}>
            {ehSuporte ? (
              <HeadsetMicOutlinedIcon className={classes.icone} fontSize="small" />
            ) : (
              <PersonAddOutlinedIcon className={classes.icone} fontSize="small" />
            )}
            <div>
              <Typography className={classes.titulo}>
                {ehSuporte
                  ? "Atendimento aguardando no Suporte"
                  : "Atendimento atribuído a você"}
              </Typography>
              {linhaDoContato && (
                <Typography className={classes.contato}>
                  {linhaDoContato}
                </Typography>
              )}
              {atual.automacao && (
                <Typography className={classes.origem}>
                  {`pela automação "${atual.automacao}"`}
                </Typography>
              )}
            </div>
          </div>
        }
        action={
          <div className={classes.acoes}>
            <Button color="primary" size="small" onClick={abrir}>
              Abrir conversa
            </Button>
            <IconButton
              size="small"
              onClick={fechar}
              aria-label="Fechar aviso"
              color="inherit"
            >
              <CloseOutlinedIcon fontSize="small" />
            </IconButton>
          </div>
        }
      />
    </Snackbar>
  );
};

export default TicketAssignedAlert;
