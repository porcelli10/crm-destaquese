import React, { useEffect, useState } from "react";

import Box from "@material-ui/core/Box";
import Button from "@material-ui/core/Button";
import Chip from "@material-ui/core/Chip";
import CircularProgress from "@material-ui/core/CircularProgress";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles(() => ({
  variaveis: { display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 },
}));

/**
 * O texto padrão da cobrança, por empresa.
 *
 * Ele é o ponto de partida de toda cobrança e o texto que a régua automática
 * vai usar quando existir — por isso mora no servidor, e não como valor
 * inicial de um campo na tela: duas fontes fariam o cliente receber uma frase
 * pelo botão e outra pelo job.
 */
const ChargeMessageModal = ({ open, onClose }) => {
  const classes = useStyles();

  const [mensagem, setMensagem] = useState("");
  const [padrao, setPadrao] = useState("");
  const [variaveis, setVariaveis] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!open) return;

    setCarregando(true);
    (async () => {
      try {
        const { data } = await api.get("/finance/charge-settings");
        setMensagem(data.mensagem || "");
        setPadrao(data.padrao || "");
        setVariaveis(data.variaveis || []);
      } catch (err) {
        toastError(err);
      } finally {
        setCarregando(false);
      }
    })();
  }, [open]);

  const salvar = async () => {
    setSalvando(true);
    try {
      const { data } = await api.put("/finance/charge-settings", { mensagem });
      setMensagem(data.mensagem);
      toast.success("Modelo salvo.");
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  /*
   * O acento é o que dobra o preço do SMS: um único caractere fora do
   * GSM-03.38 derruba o segmento de 160 para 70 caracteres. A conta exata
   * aparece no modal de cobrança, que pergunta ao servidor; aqui o aviso é
   * só para quem está escrevendo o texto não descobrir depois.
   */
  const temAcento = [...mensagem].some(c => c.charCodeAt(0) > 127);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Modelo de cobrança</DialogTitle>
      <DialogContent dividers>
        {carregando ? (
          <Box display="flex" justifyContent="center" p={3}>
            <CircularProgress size={24} />
          </Box>
        ) : (
          <>
            <Typography variant="body2" color="textSecondary" gutterBottom>
              O texto que aparece já preenchido ao cobrar. Dá para editar antes
              de enviar, uma cobrança de cada vez.
            </Typography>

            <TextField
              value={mensagem}
              onChange={(e) => setMensagem(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
              multiline
              minRows={5}
              placeholder={padrao}
            />

            <div className={classes.variaveis}>
              {variaveis.map((v) => (
                <Chip
                  key={v.key}
                  size="small"
                  variant="outlined"
                  label={v.key}
                  title={v.label}
                  onClick={() => setMensagem((t) => `${t}${v.key}`)}
                />
              ))}
            </div>

            {temAcento && (
              <Typography
                variant="caption"
                component="p"
                style={{ marginTop: 10, color: "#7A3E00" }}
              >
                Este texto tem acento. No SMS isso corta o segmento de 160 para
                70 caracteres — a mesma mensagem pode custar o dobro. No
                WhatsApp não muda nada.
              </Typography>
            )}

            <Typography
              variant="caption"
              color="textSecondary"
              component="p"
              style={{ marginTop: 10 }}
            >
              Deixar em branco restaura o texto padrão.
            </Typography>
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="secondary" disabled={salvando}>
          Cancelar
        </Button>
        <Button
          onClick={salvar}
          color="primary"
          variant="contained"
          disabled={salvando || carregando}
        >
          {salvando ? <CircularProgress size={18} color="inherit" /> : "Salvar"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ChargeMessageModal;
