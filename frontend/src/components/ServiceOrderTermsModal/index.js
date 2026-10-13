import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import Switch from "@material-ui/core/Switch";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import CircularProgress from "@material-ui/core/CircularProgress";
import { makeStyles } from "@material-ui/core/styles";

import ButtonWithSpinner from "../ButtonWithSpinner";
import api from "../../services/api";
import toastError from "../../errors/toastError";

// Mesmo teto do backend (LIMITE_DO_TERMO): lá a recusa é a garantia, aqui é
// só para avisar antes de clicar em Salvar.
const LIMITE = 5000;

const useStyles = makeStyles((theme) => ({
  ajuda: {
    fontSize: "0.8125rem",
    lineHeight: 1.5,
    color: theme.palette.tintaSuave,
    marginBottom: theme.spacing(1.5),
  },
  contador: {
    fontSize: "0.75rem",
    color: theme.palette.tintaFraca,
    textAlign: "right",
    marginTop: 4,
  },
  excedeu: {
    color: theme.palette.error.main,
  },
  carregando: {
    display: "flex",
    justifyContent: "center",
    padding: theme.spacing(4),
  },
}));

/**
 * O termo de garantia da O.S. — o texto que sai no rodapé do PDF e na página
 * pública de acompanhamento. Vale para a empresa toda; só admin abre.
 *
 * Texto igual ao padrão, ou em branco, volta a usar o padrão (o servidor não
 * grava uma cópia dele). Desligar tira o termo do PDF.
 */
const ServiceOrderTermsModal = ({ open, onClose }) => {
  const classes = useStyles();

  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [texto, setTexto] = useState("");
  const [imprimir, setImprimir] = useState(true);
  const [padrao, setPadrao] = useState("");

  useEffect(() => {
    if (!open) return undefined;
    let vivo = true;
    setCarregando(true);
    api
      .get("/service-orders/terms")
      .then(({ data }) => {
        if (!vivo) return;
        setTexto(data.texto || "");
        setPadrao(data.padrao || "");
        setImprimir(!data.desligado);
      })
      .catch((err) => vivo && toastError(err))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [open]);

  const excedeu = texto.length > LIMITE;

  const salvar = async () => {
    setSalvando(true);
    try {
      await api.put("/service-orders/terms", { texto, imprimir });
      toast.success("Termos da O.S. salvos.");
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>Termos da Ordem de Serviço</DialogTitle>
      <DialogContent dividers>
        {carregando ? (
          <div className={classes.carregando}>
            <CircularProgress size={28} />
          </div>
        ) : (
          <>
            <Typography className={classes.ajuda}>
              Este texto sai no rodapé do PDF da O.S. e na página de
              acompanhamento que o cliente abre pelo link. As quebras de linha
              são mantidas. O texto padrão é só um ponto de partida — revise
              com quem cuida do jurídico da loja.
            </Typography>

            <FormControlLabel
              control={
                <Switch
                  color="primary"
                  checked={imprimir}
                  onChange={(e) => setImprimir(e.target.checked)}
                />
              }
              label="Imprimir os termos na O.S."
            />

            <TextField
              fullWidth
              multiline
              minRows={10}
              maxRows={22}
              variant="outlined"
              label="Texto dos termos"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              disabled={!imprimir}
              error={excedeu}
              InputLabelProps={{ shrink: true }}
              style={{ marginTop: 8 }}
            />
            <Typography
              className={`${classes.contador} ${excedeu ? classes.excedeu : ""}`}
            >
              {texto.length} / {LIMITE} caracteres
            </Typography>
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button
          onClick={() => setTexto(padrao)}
          disabled={carregando || salvando || !imprimir || texto === padrao}
        >
          Restaurar texto padrão
        </Button>
        <div style={{ flex: 1 }} />
        <Button onClick={onClose} disabled={salvando}>
          Cancelar
        </Button>
        <ButtonWithSpinner
          loading={salvando}
          variant="contained"
          color="primary"
          onClick={salvar}
          disabled={carregando || (imprimir && excedeu)}
        >
          Salvar
        </ButtonWithSpinner>
      </DialogActions>
    </Dialog>
  );
};

export default ServiceOrderTermsModal;
