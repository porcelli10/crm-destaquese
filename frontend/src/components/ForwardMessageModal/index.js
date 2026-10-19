import React, { useEffect, useState } from "react";
import { useHistory } from "react-router-dom";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";
import Autocomplete from "@material-ui/lab/Autocomplete";
import { makeStyles } from "@material-ui/core/styles";
import CheckCircleOutlineIcon from "@material-ui/icons/CheckCircleOutline";
import ErrorOutlineIcon from "@material-ui/icons/ErrorOutline";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { i18n } from "../../translate/i18n";

/** O mesmo teto do servidor (helpers/encaminharMensagem). */
const MAX_DESTINOS = 5;

const useStyles = makeStyles((theme) => ({
  previa: {
    padding: theme.spacing(1, 1.5),
    marginBottom: theme.spacing(2),
    borderLeft: `3px solid ${theme.palette.primary.main}`,
    backgroundColor: theme.palette.superficie2,
    color: theme.palette.tintaSuave,
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    maxHeight: 120,
    overflow: "hidden",
  },
  aviso: {
    marginTop: theme.spacing(1.5),
    color: theme.palette.tintaFraca,
  },
  linha: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
    padding: theme.spacing(0.75, 0),
  },
  ok: { color: theme.palette.success.main },
  falha: { color: theme.palette.error.main },
  motivo: { color: theme.palette.tintaSuave },
}));

/** O motivo pode vir como chave de erro do backend (ERR_...). */
const textoDoMotivo = (motivo) => {
  if (!motivo) return "";
  const chave = `backendErrors.${motivo}`;
  return i18n.exists(chave) ? i18n.t(chave) : motivo;
};

const resumoDaMensagem = (message) => {
  if (!message) return "";
  const corpo = (message.body || "").trim();
  if (message.mediaUrl) {
    const rotulo = {
      image: "Foto",
      video: "Vídeo",
      audio: "Áudio",
      document: "Documento",
    }[message.mediaType] || "Arquivo";
    return corpo && message.mediaType !== "audio" ? `${rotulo}: ${corpo}` : rotulo;
  }
  return corpo;
};

const ForwardMessageModal = ({ open, onClose, message }) => {
  const classes = useStyles();
  const history = useHistory();

  const [busca, setBusca] = useState("");
  const [opcoes, setOpcoes] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const [escolhidos, setEscolhidos] = useState([]);
  const [enviando, setEnviando] = useState(false);
  const [resultados, setResultados] = useState(null);

  // Zera a cada abertura: herdar os destinos da vez anterior mandaria a
  // próxima mensagem para quem ninguém escolheu agora.
  useEffect(() => {
    if (open) {
      setBusca("");
      setOpcoes([]);
      setEscolhidos([]);
      setResultados(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open || busca.length < 3) return undefined;
    setCarregando(true);
    const temporizador = setTimeout(async () => {
      try {
        const { data } = await api.get("contacts", {
          params: { searchParam: busca },
        });
        setOpcoes(data.contacts || []);
      } catch (err) {
        toastError(err);
      } finally {
        setCarregando(false);
      }
    }, 500);
    return () => clearTimeout(temporizador);
  }, [busca, open]);

  const encaminhar = async () => {
    if (!message || escolhidos.length === 0) return;
    setEnviando(true);
    try {
      const { data } = await api.post(`/messages/${message.id}/forward`, {
        contactIds: escolhidos.map((c) => c.id),
      });
      setResultados(data.resultados || []);
    } catch (err) {
      toastError(err);
    } finally {
      setEnviando(false);
    }
  };

  const abrir = (uuid) => {
    onClose();
    history.push(`/tickets/${uuid}`);
  };

  return (
    <Dialog open={open} onClose={enviando ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Encaminhar mensagem</DialogTitle>
      <DialogContent>
        <Typography variant="body2" className={classes.previa}>
          {resumoDaMensagem(message)}
        </Typography>

        {resultados ? (
          resultados.map((r) => (
            <div key={r.contactId} className={classes.linha}>
              {r.ok ? (
                <CheckCircleOutlineIcon fontSize="small" className={classes.ok} />
              ) : (
                <ErrorOutlineIcon fontSize="small" className={classes.falha} />
              )}
              <div style={{ flex: 1 }}>
                <Typography variant="body2">{r.nome || `Contato ${r.contactId}`}</Typography>
                {!r.ok && (
                  <Typography variant="caption" className={classes.motivo}>
                    {textoDoMotivo(r.motivo)}
                  </Typography>
                )}
              </div>
              {r.ok && r.ticketUuid && (
                <Button size="small" color="primary" onClick={() => abrir(r.ticketUuid)}>
                  Abrir conversa
                </Button>
              )}
            </div>
          ))
        ) : (
          <>
            <Autocomplete
              multiple
              options={opcoes}
              value={escolhidos}
              filterOptions={(x) => x}
              getOptionLabel={(c) => `${c.name || ""} ${c.number ? `(${c.number})` : ""}`.trim()}
              getOptionSelected={(a, b) => a.id === b.id}
              getOptionDisabled={() => escolhidos.length >= MAX_DESTINOS}
              onChange={(e, novos) => setEscolhidos(novos.slice(0, MAX_DESTINOS))}
              onInputChange={(e, valor) => setBusca(valor)}
              loading={carregando}
              noOptionsText={
                busca.length < 3 ? "Digite ao menos 3 letras do nome ou número" : "Nenhum contato encontrado"
              }
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Para quem"
                  variant="outlined"
                  autoFocus
                  InputProps={{
                    ...params.InputProps,
                    endAdornment: (
                      <>
                        {carregando ? <CircularProgress color="inherit" size={18} /> : null}
                        {params.InputProps.endAdornment}
                      </>
                    ),
                  }}
                />
              )}
            />
            <Typography variant="caption" component="p" className={classes.aviso}>
              Até {MAX_DESTINOS} contatos. A mensagem sai como nova, pela conversa
              mais recente de cada um — sem o selo "Encaminhada" do WhatsApp. No
              WhatsApp oficial, só chega a quem escreveu nas últimas 24 horas.
            </Typography>
          </>
        )}
      </DialogContent>
      <DialogActions>
        {resultados ? (
          <Button onClick={onClose} color="primary" variant="contained">
            Fechar
          </Button>
        ) : (
          <>
            <Button onClick={onClose} disabled={enviando}>
              Cancelar
            </Button>
            <Button
              onClick={encaminhar}
              color="primary"
              variant="contained"
              disabled={enviando || escolhidos.length === 0}
            >
              {enviando ? <CircularProgress size={20} /> : "Encaminhar"}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
};

export default ForwardMessageModal;
