import React, { useState, useEffect } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Switch from "@material-ui/core/Switch";
import { makeStyles } from "@material-ui/core/styles";

import { toast } from "react-toastify";
import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
  ajuda: {
    fontSize: "0.78rem",
    lineHeight: 1.55,
    color: theme.palette.type === "light" ? "#6B6B6B" : theme.palette.tintaSuave,
    marginBottom: theme.spacing(1.5),
  },
  estado: {
    fontSize: "0.78rem",
    lineHeight: 1.5,
    padding: theme.spacing(1, 1.25),
    borderRadius: 6,
    marginTop: theme.spacing(1.5),
  },
  ok: {
    borderLeft: "3px solid #3FA45B",
    backgroundColor:
      theme.palette.type === "light" ? "#F0F7F2" : "rgba(63,164,91,0.12)",
  },
  erro: {
    borderLeft: "3px solid #D14343",
    backgroundColor:
      theme.palette.type === "light" ? "#FBF1F1" : "rgba(209,67,67,0.12)",
  },
}));

const formatDate = (s) =>
  s
    ? new Date(s).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

/**
 * Para onde as vendas fechadas são devolvidas à Meta.
 *
 * O token nunca volta do servidor — por isso o campo fica vazio na edição e
 * só é enviado quando o admin cola um novo. Trocar o dataset ou desligar o
 * envio não exige recolar o token.
 */
const MetaConversionConfigModal = ({ open, onClose, onSaved }) => {
  const classes = useStyles();

  const [datasetId, setDatasetId] = useState("");
  const [token, setToken] = useState("");
  const [active, setActive] = useState(true);
  const [valorMedio, setValorMedio] = useState("");
  // Só para o botão Testar: nunca é gravado, senão as conversões reais iriam
  // para "Eventos de teste" e a trava as daria como enviadas.
  const [codigoTeste, setCodigoTeste] = useState("");
  const [resultadoTeste, setResultadoTeste] = useState(null);
  const [config, setConfig] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (!open) return;

    (async () => {
      setToken("");
      setResultadoTeste(null);
      try {
        const { data } = await api.get("/meta-ads/conversion-config");
        setConfig(data || null);
        setDatasetId(data?.datasetId || "");
        setActive(data?.active !== undefined ? data.active : true);
        setValorMedio(data?.defaultValue ? String(data.defaultValue) : "");
      } catch (err) {
        setConfig(null);
      }
    })();
  }, [open]);

  const handleTestar = async () => {
    setOcupado(true);
    try {
      const { data } = await api.post("/meta-ads/conversion-config/test", {
        datasetId,
        accessToken: token || undefined,
        testEventCode: codigoTeste.trim() || undefined,
      });
      // Na tela e não num toast: a mensagem da Meta é longa e diz o que fazer.
      setResultadoTeste(data);
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(false);
    }
  };

  const handleSalvar = async () => {
    setOcupado(true);
    try {
      const { data } = await api.put("/meta-ads/conversion-config", {
        datasetId,
        accessToken: token || undefined,
        active,
        defaultValue: valorMedio,
      });
      setConfig(data);
      setToken("");
      toast.success("Destino das conversões salvo!");
      onSaved && onSaved();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(false);
    }
  };

  const handleRemover = async () => {
    setOcupado(true);
    try {
      await api.delete("/meta-ads/conversion-config");
      toast.success("Destino removido. Volta a valer o dataset da conta de WhatsApp.");
      onSaved && onSaved();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(false);
    }
  };

  const ultimoEnvio = formatDate(config?.lastEventAt);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Para onde vão as conversões</DialogTitle>
      <DialogContent>
        <Typography className={classes.ajuda}>
          Quando um negócio é fechado com valor no pipeline, o CRM devolve a
          venda à Meta para a campanha aprender com quem compra. Informe o
          dataset (pixel) e o token de acesso gerados no{" "}
          <strong>Gerenciador de Eventos</strong> — o mesmo par que você usaria
          numa integração direta.
        </Typography>

        <TextField
          label="Id do dataset (pixel)"
          value={datasetId}
          onChange={(e) => setDatasetId(e.target.value)}
          variant="outlined"
          margin="dense"
          fullWidth
          placeholder="Ex.: 123456789012345"
        />

        <TextField
          label="Token de acesso"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          variant="outlined"
          margin="dense"
          fullWidth
          type="password"
          placeholder={
            config?.hasToken
              ? "Guardado — preencha só para substituir"
              : "Cole o token do Gerenciador de Eventos"
          }
          helperText="O token nunca é devolvido pela tela. Deixe em branco para manter o atual."
        />

        <TextField
          label="Valor médio da venda (R$)"
          value={valorMedio}
          onChange={(e) => setValorMedio(e.target.value.replace(/[^0-9.,]/g, ""))}
          variant="outlined"
          margin="dense"
          fullWidth
          placeholder="Ex.: 350"
          helperText="Usado quando o card vai para a coluna de fechamento SEM valor lançado. Vazio = só envia a venda com valor no card."
        />

        <TextField
          label="Código de teste (opcional)"
          value={codigoTeste}
          onChange={(e) => setCodigoTeste(e.target.value)}
          variant="outlined"
          margin="dense"
          fullWidth
          placeholder="Ex.: TEST12345"
          helperText="Gerenciador de Eventos > Eventos de teste. Com ele, o botão Testar manda um evento de agendamento que só aparece lá e não afeta a campanha. Não é salvo."
        />

        <FormControlLabel
          control={
            <Switch
              color="primary"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
            />
          }
          label="Enviar conversões por este dataset"
        />

        {resultadoTeste && (
          <div
            className={`${classes.estado} ${
              resultadoTeste.ok ? classes.ok : classes.erro
            }`}
          >
            <strong>Teste:</strong> {resultadoTeste.message}
          </div>
        )}

        {config && (ultimoEnvio || config.lastError) && (
          <div
            className={`${classes.estado} ${
              config.lastError ? classes.erro : classes.ok
            }`}
          >
            {config.lastError ? (
              <>
                <strong>Última tentativa falhou:</strong> {config.lastError}
              </>
            ) : (
              <>
                <strong>Última conversão enviada:</strong> {ultimoEnvio}
              </>
            )}
          </div>
        )}
      </DialogContent>
      <DialogActions>
        {config?.id && (
          <Button onClick={handleRemover} disabled={ocupado} color="secondary">
            Remover
          </Button>
        )}
        <Button onClick={onClose} color="secondary">
          Cancelar
        </Button>
        <Button
          onClick={handleTestar}
          color="primary"
          variant="outlined"
          disabled={ocupado || !datasetId.trim()}
        >
          Testar
        </Button>
        <Button
          onClick={handleSalvar}
          color="primary"
          variant="contained"
          disabled={ocupado || !datasetId.trim()}
        >
          Salvar
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default MetaConversionConfigModal;
