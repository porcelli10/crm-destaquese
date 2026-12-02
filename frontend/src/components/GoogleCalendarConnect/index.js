import React, { useCallback, useContext, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import Autocomplete from "@material-ui/lab/Autocomplete";
import { makeStyles } from "@material-ui/core/styles";
import EventAvailableOutlinedIcon from "@material-ui/icons/EventAvailableOutlined";
import LinkOffOutlinedIcon from "@material-ui/icons/LinkOffOutlined";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import ConfirmationModal from "../ConfirmationModal";
import { AuthContext } from "../../context/Auth/AuthContext";

const useStyles = makeStyles((theme) => ({
  wrapper: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    minWidth: 0,
    maxWidth: "100%",
    // No celular o seletor de agenda e o "Desconectar" ocupam uma linha
    // própria; sem isto eles empurravam o "Novo agendamento" para fora da tela.
    [theme.breakpoints.down("xs")]: {
      flex: "1 1 100%",
      "& > *": { flex: "1 1 auto" },
    },
  },
  conta: {
    fontSize: 12,
    color: theme.palette.tintaSuave,
    maxWidth: 220,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  seletor: {
    minWidth: 260,
    [theme.breakpoints.down("xs")]: {
      minWidth: 0,
      width: "100%",
    },
  },
}));

/**
 * Conecta a agenda do Google da EMPRESA (uma por empresa, não por atendente).
 *
 * O token nunca passa por aqui: o popup vai direto ao Google, o Google devolve
 * o código ao backend e o backend guarda. O frontend só sabe se está conectado
 * e a qual conta.
 */
const GoogleCalendarConnect = ({ onChange }) => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);
  const isAdmin = user?.profile === "admin";

  const [status, setStatus] = useState(null);
  const [conectando, setConectando] = useState(false);
  const [confirmarRemocao, setConfirmarRemocao] = useState(false);
  const [agendas, setAgendas] = useState([]);
  const [trocando, setTrocando] = useState(false);

  /*
   * O aviso ao pai passa por uma ref, não pela lista de dependências.
   *
   * `onChange` costuma chegar como função nova a cada render do pai; se
   * entrasse nas dependências de `carregarStatus`, o efeito abaixo refaria a
   * chamada a cada render — e como ele muda o estado do pai, isso fecha um laço
   * infinito de requisições.
   */
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const carregarStatus = useCallback(async () => {
    try {
      const { data } = await api.get("/google-calendar/status");
      setStatus(data);
      // Inclusive na primeira carga: é assim que a tela sabe que já existe uma
      // agenda conectada sem precisar consultar o status por conta própria.
      if (onChangeRef.current) onChangeRef.current(data);
      return data;
    } catch (err) {
      // Agenda é acessório da tela: falhar aqui não pode atrapalhar os
      // agendamentos, que são o assunto principal.
      setStatus({ conectado: false, configurado: false });
      return null;
    }
  }, []);

  useEffect(() => {
    carregarStatus();
  }, [carregarStatus]);

  /*
   * A lista de agendas da conta, só para quem pode trocar.
   *
   * `primary` costuma estar vazia em conta usada só para integração — os
   * compromissos moram numa agenda de trabalho ou numa compartilhada. Sem poder
   * escolher, a tela buscaria para sempre na agenda errada.
   */
  const conectado = Boolean(status?.conectado);
  useEffect(() => {
    if (!conectado || !isAdmin) {
      setAgendas([]);
      return undefined;
    }

    let ativo = true;
    (async () => {
      try {
        const { data } = await api.get("/google-calendar/calendars");
        if (ativo) setAgendas(data.calendars || []);
      } catch (err) {
        if (ativo) setAgendas([]);
        toastError(err);
      }
    })();

    return () => {
      ativo = false;
    };
  }, [conectado, isAdmin]);

  const handleTrocarAgenda = async (calendarId) => {
    try {
      setTrocando(true);
      await api.put("/google-calendar/calendar", { calendarId });
      // Recarregar avisa a tela, que refaz a busca dos eventos na agenda nova.
      await carregarStatus();
    } catch (err) {
      toastError(err);
    } finally {
      setTrocando(false);
    }
  };

  /*
   * O popup é servido pelo BACKEND (a rota de callback), então é de lá que a
   * mensagem chega — não do frontend. Conferir a origem evita aceitar um aviso
   * de "conectou" forjado por outra aba.
   */
  useEffect(() => {
    const backendOrigin = (() => {
      try {
        return new URL(process.env.REACT_APP_BACKEND_URL).origin;
      } catch (e) {
        return null;
      }
    })();

    const aoReceber = async (event) => {
      if (backendOrigin && event.origin !== backendOrigin) return;
      if (event.data?.source !== "google-calendar") return;

      setConectando(false);

      if (event.data.ok) {
        toast.success("Agenda do Google conectada.");
        // `carregarStatus` já avisa a tela — não repita a chamada aqui.
        await carregarStatus();
      } else {
        toast.error(event.data.message || "Não foi possível conectar a agenda.");
      }
    };

    window.addEventListener("message", aoReceber);
    return () => window.removeEventListener("message", aoReceber);
  }, [carregarStatus]);

  const handleConectar = async () => {
    try {
      setConectando(true);
      const { data } = await api.get("/google-calendar/auth-url");
      const popup = window.open(
        data.url,
        "google-calendar-oauth",
        "width=520,height=680"
      );
      if (!popup) {
        setConectando(false);
        toast.error("O navegador bloqueou a janela. Libere os pop-ups do site.");
      }
    } catch (err) {
      setConectando(false);
      toastError(err);
    }
  };

  const handleDesconectar = async () => {
    try {
      await api.delete("/google-calendar");
      toast.success("Agenda desconectada.");
      await carregarStatus();
    } catch (err) {
      toastError(err);
    }
    setConfirmarRemocao(false);
  };

  if (!status) return null;

  // Sem GOOGLE_CLIENT_ID no backend o botão só levaria a um erro. Quem pode
  // resolver isso é o administrador do sistema, não quem está na tela.
  if (!status.configurado) {
    if (!isAdmin) return null;
    return (
      <Tooltip title="Defina GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REDIRECT_URI no backend para liberar.">
        <span>
          <Button variant="outlined" color="primary" disabled startIcon={<EventAvailableOutlinedIcon />}>
            Agenda do Google
          </Button>
        </span>
      </Tooltip>
    );
  }

  if (status.conectado) {
    return (
      <div className={classes.wrapper}>
        <ConfirmationModal
          title="Desconectar a agenda do Google?"
          open={confirmarRemocao}
          onClose={() => setConfirmarRemocao(false)}
          onConfirm={handleDesconectar}
        >
          Os compromissos deixam de aparecer nesta tela. Nada é apagado da sua
          agenda do Google, e os agendamentos do CRM continuam como estão.
        </ConfirmationModal>

        {isAdmin && agendas.length > 0 ? (
          /* Autocomplete, não Select: nesta operação a conta tem 80 agendas
             (uma por cliente), e uma lista de rolagem sem busca seria inútil. */
          <Autocomplete
            className={classes.seletor}
            size="small"
            disableClearable
            options={agendas}
            getOptionLabel={(agenda) =>
              /* "(somente leitura)" no rótulo porque a lista vem com
                 `minAccessRole=reader`: escolher uma agenda que a conta só
                 consegue ler é legítimo para VER os compromissos, mas marcar
                 nela devolveria 403 no clique. Medido na conta desta operação:
                 2 das 87 agendas estão nesse caso. */
              `${agenda.nome}${agenda.principal ? " (principal)" : ""}${
                agenda.podeEscrever === false ? " — somente leitura" : ""
              }`
            }
            getOptionSelected={(agenda, valor) => agenda.id === valor?.id}
            value={
              agendas.find((a) => a.id === status.calendarId) || agendas[0]
            }
            disabled={trocando}
            onChange={(_, agenda) => {
              if (agenda?.id) handleTrocarAgenda(agenda.id);
            }}
            renderInput={(params) => (
              <TextField
                {...params}
                variant="outlined"
                label="Agenda"
                helperText={status.email || ""}
              />
            )}
          />
        ) : (
          <Typography className={classes.conta} title={status.email || ""}>
            Agenda: {status.email || "conectada"}
          </Typography>
        )}

        {/*
          O aviso está NA TELA, não num log.

          Token já emitido não ganha escopo novo: quem conectou a agenda antes
          de 2026-08-20 autorizou só a leitura, e o botão "Novo compromisso" nem
          aparece para essa empresa. Sem esta frase, o admin não teria como
          descobrir que existe um recurso a um clique de distância — e a única
          pista seria a ausência de um botão que ele nunca viu.
        */}
        {isAdmin && !status.podeMarcarCompromisso && (
          <Tooltip title="A autorização atual é somente de leitura. Clique em Conectar para autorizar de novo, agora também com permissão de marcar.">
            <Button
              variant="outlined"
              color="primary"
              size="small"
              onClick={handleConectar}
              disabled={conectando}
            >
              Reconectar para marcar compromissos
            </Button>
          </Tooltip>
        )}
        {isAdmin && (
          <Button
            variant="outlined"
            color="primary"
            startIcon={<LinkOffOutlinedIcon />}
            onClick={() => setConfirmarRemocao(true)}
          >
            Desconectar
          </Button>
        )}
      </div>
    );
  }

  // Não conectada: só admin conecta. Para os demais a tela segue sem a agenda.
  if (!isAdmin) return null;

  return (
    <Button
      variant="outlined"
      color="primary"
      startIcon={<EventAvailableOutlinedIcon />}
      disabled={conectando}
      onClick={handleConectar}
    >
      {conectando ? "Aguardando o Google..." : "Conectar agenda do Google"}
    </Button>
  );
};

export default GoogleCalendarConnect;
