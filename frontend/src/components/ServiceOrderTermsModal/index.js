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
  // Folha única A4 (`osPdfFolhaUnica`): desligada por padrão. `abandonoDias`
  // vem da régua de lembretes (Avisos) e só é mostrado aqui.
  const [folhaUnica, setFolhaUnica] = useState(false);
  const [abandonoDias, setAbandonoDias] = useState(null);

  useEffect(() => {
    if (!open) return undefined;
    let vivo = true;
    setCarregando(true);
    Promise.all([
      api.get("/service-orders/terms"),
      api.get("/service-orders/pdf-options"),
    ])
      .then(([{ data }, { data: opcoes }]) => {
        if (!vivo) return;
        setTexto(data.texto || "");
        setPadrao(data.padrao || "");
        setImprimir(!data.desligado);
        setFolhaUnica(Boolean(opcoes.folhaUnica));
        setAbandonoDias(opcoes.abandonoDias || null);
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
      await api.put("/service-orders/pdf-options", { folhaUnica });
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
      <DialogTitle>Termos e impressão da Ordem de Serviço</DialogTitle>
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

            <FormControlLabel
              style={{ marginTop: 16 }}
              control={
                <Switch
                  color="primary"
                  checked={folhaUnica}
                  onChange={(e) => setFolhaUnica(e.target.checked)}
                />
              }
              label="PDF em folha única A4"
            />
            <Typography className={classes.ajuda}>
              O PDF da O.S. sai numa página só, para imprimir e o cliente
              assinar no balcão: dados do cliente e do aparelho, acessórios,
              estado na entrada, defeito, prazos, termos, código de barras do
              número e o quadro "Conferido por" da retirada. As fotos ficam de
              fora (vão ao cliente separadas) e textos muito longos terminam em
              "…". Desligado, o PDF completo continua como sempre.
              {abandonoDias
                ? ` A cláusula de retirada (abandono em ${abandonoDias} dias, da régua de lembretes) sai junto com os termos.`
                : " A cláusula de abandono só sai quando o abandono estiver ligado na régua de lembretes (Avisos)."}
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
