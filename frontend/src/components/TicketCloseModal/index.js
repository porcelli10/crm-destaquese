import React, { useEffect, useState } from "react";

import Button from "@material-ui/core/Button";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import MenuItem from "@material-ui/core/MenuItem";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import ButtonWithSpinner from "../ButtonWithSpinner";
import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
  campo: {
    marginTop: theme.spacing(1),
  },
  aviso: {
    fontSize: "0.8125rem",
    lineHeight: 1.45,
    color: theme.palette.tintaSuave,
    marginTop: theme.spacing(1),
  },
}));

/**
 * Pergunta POR QUE o atendimento está sendo finalizado.
 *
 * Ele só coleta — quem chama é que manda o `PUT /tickets/:id`, porque os dois
 * botões de finalizar montam corpos diferentes (o do card leva a fila, o do
 * cabeçalho zera a integração). Um modal que fizesse a requisição sozinho
 * obrigaria a unificar aqueles dois corpos, e a diferença entre eles é real.
 *
 * A lista de motivos e a EXIGÊNCIA vêm juntas da mesma rota: exigir é mais do
 * que o interruptor da empresa — depende também de existir motivo cadastrado.
 * Decidir isso na tela faria a regra existir em dois lugares, e o dia em que
 * elas discordassem o atendente veria um botão travado sem saber por quê.
 */
const TicketCloseModal = ({ open, onClose, onConfirm, loading }) => {
  const classes = useStyles();

  const [reasons, setReasons] = useState([]);
  const [required, setRequired] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [reasonId, setReasonId] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!open) return;

    // Zera a cada abertura: o motivo é daquele atendimento, e reaproveitar a
    // escolha anterior carimbaria no próximo o motivo do ticket passado.
    setReasonId("");
    setNote("");

    let vivo = true;
    const carregar = async () => {
      setCarregando(true);
      try {
        const { data } = await api.get("/ticket-close-reasons");
        if (!vivo) return;
        setReasons(data.reasons || []);
        setRequired(!!data.required);
      } catch (err) {
        if (vivo) toastError(err);
      } finally {
        if (vivo) setCarregando(false);
      }
    };
    carregar();

    return () => {
      vivo = false;
    };
  }, [open]);

  const semMotivos = !carregando && reasons.length === 0;
  const faltaEscolher = required && !reasonId;

  const confirmar = () => {
    onConfirm({
      closeReasonId: reasonId || null,
      closeNote: note.trim() || null,
    });
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="xs"
      fullWidth
      aria-labelledby="finalizar-atendimento"
    >
      <DialogTitle id="finalizar-atendimento">
        Finalizar atendimento
      </DialogTitle>
      <DialogContent dividers>
        <TextField
          select
          fullWidth
          size="small"
          variant="outlined"
          label="Motivo"
          className={classes.campo}
          value={reasonId}
          onChange={(e) => setReasonId(e.target.value)}
          disabled={carregando || semMotivos}
          required={required}
          InputLabelProps={{ shrink: true }}
          helperText={
            required
              ? "Escolha o motivo para finalizar."
              : "Opcional — ajuda a entender por que os atendimentos terminam."
          }
        >
          {/* A opção vazia existe só quando o motivo é opcional: com ela numa
              lista obrigatória, o atendente escolheria "nada" e o campo
              pareceria preenchido. */}
          {!required && <MenuItem value="">Sem motivo</MenuItem>}
          {reasons.map((reason) => (
            <MenuItem key={reason.id} value={reason.id}>
              {reason.name}
            </MenuItem>
          ))}
        </TextField>

        {semMotivos && (
          <Typography className={classes.aviso}>
            Nenhum motivo cadastrado ainda. Um administrador cadastra a lista em
            Configurações › Motivos de finalização — até lá o atendimento é
            finalizado sem motivo.
          </Typography>
        )}

        <TextField
          fullWidth
          multiline
          rows={3}
          size="small"
          variant="outlined"
          label="Observação"
          placeholder="O que a lista não explica (opcional)"
          className={classes.campo}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          InputLabelProps={{ shrink: true }}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="default" disabled={loading}>
          Cancelar
        </Button>
        <ButtonWithSpinner
          loading={loading}
          variant="contained"
          color="primary"
          onClick={confirmar}
          // Botão travado sem explicação é o pior dos mundos: o `helperText` do
          // campo já diz que o motivo é obrigatório.
          disabled={carregando || faltaEscolher}
        >
          Finalizar
        </ButtonWithSpinner>
      </DialogActions>
    </Dialog>
  );
};

export default TicketCloseModal;
