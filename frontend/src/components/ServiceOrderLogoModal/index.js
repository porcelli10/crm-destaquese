import React, { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";
import { makeStyles } from "@material-ui/core/styles";

import ImageOutlinedIcon from "@material-ui/icons/ImageOutlined";
import PublishOutlinedIcon from "@material-ui/icons/PublishOutlined";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";

import api from "../../services/api";
import toastError from "../../errors/toastError";

// Mesma régua do backend (ServiceOrderLogoService). O PDFKit embute a imagem
// como está — não redimensiona —, e o PDF vai para o cliente por WhatsApp.
const MAX_BYTES = 600 * 1024;
const ACEITOS = ["image/png", "image/jpeg", "image/jpg"];

const useStyles = makeStyles((theme) => ({
  preview: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    height: 140,
    borderRadius: 12,
    border:
      theme.palette.type === "light" ? "1px dashed #D6D1C6" : "1px dashed #444",
    // Fundo claro de propósito: é como a logo aparece no PDF, que tem
    // cabeçalho branco quando há marca. Prévia em fundo escuro esconderia
    // justamente o problema de uma logo com texto claro.
    backgroundColor: "#FFFFFF",
    padding: theme.spacing(1.5),
    boxSizing: "border-box",
    marginBottom: theme.spacing(1.5),
  },
  img: {
    maxHeight: "100%",
    maxWidth: "100%",
    objectFit: "contain",
  },
  vazio: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 6,
    color: "#8A8A8A",
    fontSize: "0.8125rem",
  },
  ajuda: {
    fontSize: "0.75rem",
    lineHeight: 1.5,
    color: theme.palette.type === "light" ? "#6B6B6B" : theme.palette.tintaSuave,
  },
  acoes: {
    display: "flex",
    gap: theme.spacing(1),
    marginBottom: theme.spacing(1.5),
  },
}));

const ServiceOrderLogoModal = ({ open, onClose }) => {
  const classes = useStyles();
  const inputRef = useRef(null);

  const [fileName, setFileName] = useState(null);
  const [loading, setLoading] = useState(false);
  const [enviando, setEnviando] = useState(false);

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/service-orders/logo");
      setFileName(data?.fileName || null);
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) carregar();
  }, [open, carregar]);

  const handleEscolher = () => inputRef.current?.click();

  const handleArquivo = async (e) => {
    const file = e.target.files?.[0];
    // Limpa já: sem isto, escolher o MESMO arquivo depois de um erro não
    // dispara o onChange e parece que o botão travou.
    e.target.value = "";
    if (!file) return;

    if (!ACEITOS.includes(file.type)) {
      toast.error("A logo precisa ser PNG ou JPG.");
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error(
        `A logo tem ${Math.round(file.size / 1024)} KB e o limite é 600 KB. Exporte uma versão menor.`
      );
      return;
    }

    setEnviando(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const { data } = await api.post("/service-orders/logo", formData);
      setFileName(data?.fileName || null);
      toast.success("Logo atualizada. As próximas O.S. já saem com ela.");
    } catch (err) {
      toastError(err);
    } finally {
      setEnviando(false);
    }
  };

  const handleRemover = async () => {
    setEnviando(true);
    try {
      await api.delete("/service-orders/logo");
      setFileName(null);
      toast.success("Logo removida. As O.S. voltam ao cabeçalho padrão.");
    } catch (err) {
      toastError(err);
    } finally {
      setEnviando(false);
    }
  };

  const url = fileName
    ? `${process.env.REACT_APP_BACKEND_URL}/public/${fileName}`
    : null;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>Logo da empresa</DialogTitle>
      <DialogContent>
        <div className={classes.preview}>
          {loading ? (
            <CircularProgress size={24} />
          ) : url ? (
            <img src={url} alt="Logo da empresa" className={classes.img} />
          ) : (
            <span className={classes.vazio}>
              <ImageOutlinedIcon />
              Nenhuma logo configurada
            </span>
          )}
        </div>

        <div className={classes.acoes}>
          <Button
            variant="outlined"
            color="primary"
            size="small"
            startIcon={<PublishOutlinedIcon />}
            onClick={handleEscolher}
            disabled={enviando}
          >
            {fileName ? "Trocar" : "Escolher imagem"}
          </Button>
          {fileName && (
            <Button
              variant="outlined"
              size="small"
              startIcon={<DeleteOutlineIcon />}
              onClick={handleRemover}
              disabled={enviando}
            >
              Remover
            </Button>
          )}
          {enviando && <CircularProgress size={22} />}
        </div>

        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg"
          style={{ display: "none" }}
          onChange={handleArquivo}
        />

        <Typography className={classes.ajuda}>
          Aparece no cabeçalho do PDF da Ordem de Serviço. Com logo, o cabeçalho
          fica branco e o roxo vira um filete — uma logo de texto escuro
          desapareceria sobre a faixa roxa.
          <br />
          <br />
          PNG ou JPG, até 600 KB. O arquivo entra no PDF do jeito que for
          enviado, e esse PDF vai ao cliente por WhatsApp — por isso o limite.
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="primary" variant="contained">
          Fechar
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ServiceOrderLogoModal;
