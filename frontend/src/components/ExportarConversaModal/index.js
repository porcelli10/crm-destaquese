import React, { useState } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Switch from "@material-ui/core/Switch";
import Grid from "@material-ui/core/Grid";
import { makeStyles } from "@material-ui/core/styles";

import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
  legenda: {
    display: "block",
    marginBottom: theme.spacing(2),
  },
  linha: {
    marginBottom: theme.spacing(1),
  },
}));

/**
 * Exporta a conversa de um atendimento em PDF.
 *
 * O período é opcional: em branco significa a conversa inteira. Ele existe
 * porque há atendimentos com **4.633 mensagens** na base — quem precisa só da
 * última semana não deveria baixar seis meses.
 *
 * As imagens vêm por padrão: são elas que fazem o PDF valer mais que um
 * copiar-e-colar. O interruptor existe para quem quer só o texto, ou para o
 * caso de uma conversa cheia de fotos.
 */
const ExportarConversaModal = ({ open, onClose, ticketId }) => {
  const classes = useStyles();
  const [desde, setDesde] = useState("");
  const [ate, setAte] = useState("");
  const [comImagens, setComImagens] = useState(true);
  const [gerando, setGerando] = useState(false);

  const handleExportar = async () => {
    if (!ticketId) return;

    if (desde && ate && desde > ate) {
      toast.warn("A data inicial é depois da final.");
      return;
    }

    setGerando(true);
    try {
      const { data, headers } = await api.get(`/tickets/${ticketId}/pdf`, {
        params: {
          // Vazio não vai: o backend trata ausência como "conversa completa".
          desde: desde || undefined,
          // O fim do dia, senão escolher "19/08" cortaria tudo que aconteceu
          // depois da meia-noite — ou seja, o dia inteiro.
          ate: ate ? `${ate}T23:59:59` : undefined,
          comImagens: comImagens ? undefined : "false",
        },
        responseType: "blob",
      });

      const total = headers["x-total-mensagens"];
      if (total === "0") {
        toast.warn("Não há mensagens no período escolhido.");
        setGerando(false);
        return;
      }

      // O nome vem do servidor (Content-Disposition, exposto pelo CORS); sem
      // ele, um nome montado aqui.
      const disposicao = headers["content-disposition"] || "";
      const doServidor = /filename="([^"]+)"/.exec(disposicao);
      const nome = doServidor ? doServidor[1] : `conversa-${ticketId}.pdf`;

      const url = window.URL.createObjectURL(
        new Blob([data], { type: "application/pdf" })
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = nome;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Sem revogar, o blob fica na memória da aba até recarregar — e uma
      // conversa com fotos são dezenas de MB.
      window.URL.revokeObjectURL(url);

      toast.success(
        `Conversa exportada${total ? ` (${total} mensagens)` : ""}.`
      );
      onClose();
    } catch (err) {
      /*
       * A resposta de erro também chega como Blob por causa do
       * `responseType`, então o `toastError` leria "[object Blob]". Aqui ela
       * é lida de volta como texto para a mensagem do backend aparecer.
       */
      if (err?.response?.data instanceof Blob) {
        try {
          const texto = await err.response.data.text();
          err.response.data = JSON.parse(texto);
        } catch (e) {
          // resposta que não era JSON: deixa o toastError com o genérico
        }
      }
      toastError(err);
    } finally {
      setGerando(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Exportar conversa em PDF</DialogTitle>
      <DialogContent dividers>
        <Typography
          variant="caption"
          color="textSecondary"
          className={classes.legenda}
        >
          Sem período, o PDF traz a conversa inteira.
        </Typography>

        <Grid container spacing={2} className={classes.linha}>
          <Grid item xs={6}>
            <TextField
              label="De"
              type="date"
              variant="outlined"
              size="small"
              fullWidth
              InputLabelProps={{ shrink: true }}
              value={desde}
              onChange={(e) => setDesde(e.target.value)}
            />
          </Grid>
          <Grid item xs={6}>
            <TextField
              label="Até"
              type="date"
              variant="outlined"
              size="small"
              fullWidth
              InputLabelProps={{ shrink: true }}
              value={ate}
              onChange={(e) => setAte(e.target.value)}
            />
          </Grid>
        </Grid>

        <FormControlLabel
          control={
            <Switch
              checked={comImagens}
              onChange={(e) => setComImagens(e.target.checked)}
              color="primary"
            />
          }
          label="Incluir as imagens"
        />
        <Typography variant="caption" color="textSecondary" display="block">
          {/* Honestidade sobre o que o PDF não consegue desenhar, para o
              resultado não parecer defeito. */}
          Áudio, vídeo e documento aparecem como uma linha dizendo o que eram —
          o PDF só desenha JPEG e PNG.
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="secondary" disabled={gerando}>
          Cancelar
        </Button>
        <Button
          onClick={handleExportar}
          color="primary"
          variant="contained"
          disabled={gerando}
        >
          {gerando ? (
            <CircularProgress size={20} color="inherit" />
          ) : (
            "Exportar"
          )}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ExportarConversaModal;
