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

import Divider from "@material-ui/core/Divider";
import ServiceOrderBrandingSection from "../ServiceOrderBrandingSection";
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
  secao: {
    fontSize: "0.8125rem",
    fontWeight: 700,
    margin: theme.spacing(2.5, 0, 1),
  },
  faixa: {
    height: 44,
    borderRadius: 8,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: theme.spacing(0, 1.5),
    fontWeight: 700,
    fontSize: "0.875rem",
    marginBottom: theme.spacing(1),
  },
  cores: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    marginBottom: theme.spacing(1),
  },
  amostra: {
    width: 26,
    height: 26,
    borderRadius: "50%",
    border: "2px solid transparent",
    cursor: "pointer",
    padding: 0,
  },
  amostraAtiva: {
    boxShadow: `0 0 0 2px ${theme.palette.primary.main}`,
  },
  seletor: {
    width: 34,
    height: 28,
    border: "none",
    padding: 0,
    background: "none",
    cursor: "pointer",
  },
  acoes: {
    display: "flex",
    gap: theme.spacing(1),
    marginBottom: theme.spacing(1.5),
  },
}));

// Sugestões para quem não tem o hex da marca à mão; o seletor ao lado aceita
// qualquer cor.
const SUGESTOES = [
  "#682EE3", "#1E63D6", "#0B3D91", "#00897B", "#2E7D32",
  "#F9A825", "#EF6C00", "#C62828", "#AD1457", "#37474F", "#1A1A1A",
];

// Espelho do helpers/corDaOs do backend, só para a PRÉVIA: o texto da faixa é
// branco ou tinta, o que contrastar mais. Quem decide o PDF é o servidor.
const luminancia = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
    .map((c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    })
    .reduce((acc, v, i) => acc + v * [0.2126, 0.7152, 0.0722][i], 0);
};
const textoSobre = (hex) => {
  const l = luminancia(hex);
  const contraBranco = 1.05 / (l + 0.05);
  const lTinta = luminancia("#1A1A1A");
  const contraTinta = (Math.max(l, lTinta) + 0.05) / (Math.min(l, lTinta) + 0.05);
  return contraBranco >= contraTinta ? "#FFFFFF" : "#1A1A1A";
};

const ServiceOrderLogoModal = ({ open, onClose }) => {
  const classes = useStyles();
  const inputRef = useRef(null);

  const [fileName, setFileName] = useState(null);
  const [loading, setLoading] = useState(false);
  const [enviando, setEnviando] = useState(false);

  // Cor da marca no PDF. `corSalva` nulo = o padrão (`corPadrao`).
  const [corPadrao, setCorPadrao] = useState("#682EE3");
  const [corSalva, setCorSalva] = useState(null);
  const [cor, setCor] = useState("#682EE3");
  const [salvandoCor, setSalvandoCor] = useState(false);

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const [{ data }, { data: dadosCor }] = await Promise.all([
        api.get("/service-orders/logo"),
        api.get("/service-orders/color"),
      ]);
      setFileName(data?.fileName || null);
      const padrao = dadosCor?.padrao || "#682EE3";
      setCorPadrao(padrao);
      setCorSalva(dadosCor?.color || null);
      setCor(dadosCor?.color || padrao);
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

  const corAtual = (corSalva || corPadrao).toUpperCase();
  const corMudou = cor.toUpperCase() !== corAtual;

  const salvarCor = async (valor) => {
    setSalvandoCor(true);
    try {
      const { data } = await api.put("/service-orders/color", { color: valor });
      setCorSalva(data?.color || null);
      setCor(data?.color || data?.padrao || corPadrao);
      toast.success("Cor salva. As próximas O.S. já saem com ela.");
    } catch (err) {
      toastError(err);
    } finally {
      setSalvandoCor(false);
    }
  };

  const url = fileName
    ? `${process.env.REACT_APP_BACKEND_URL}/public/${fileName}`
    : null;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Personalizar a O.S.</DialogTitle>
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
          fica branco e a cor vira um filete — uma logo de texto escuro
          desapareceria sobre a faixa colorida.
          <br />
          <br />
          PNG ou JPG, até 600 KB. O arquivo entra no PDF do jeito que for
          enviado, e esse PDF vai ao cliente por WhatsApp — por isso o limite.
        </Typography>

        <Typography className={classes.secao}>Cor da O.S.</Typography>
        {/* Prévia da faixa como ela sai no PDF SEM logo. Com logo, a cor
            aparece no filete, nos títulos e no total. */}
        <div
          className={classes.faixa}
          style={{ backgroundColor: cor, color: textoSobre(cor) }}
        >
          <span>Sua empresa</span>
          <span>O.S. Nº 0042</span>
        </div>
        <div className={classes.cores}>
          {SUGESTOES.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Usar a cor ${c}`}
              title={c}
              className={`${classes.amostra} ${
                c === cor.toUpperCase() ? classes.amostraAtiva : ""
              }`}
              style={{ backgroundColor: c }}
              onClick={() => setCor(c)}
            />
          ))}
          <input
            type="color"
            aria-label="Escolher outra cor"
            title="Escolher outra cor"
            className={classes.seletor}
            value={cor}
            onChange={(e) => setCor(e.target.value)}
          />
        </div>
        <div className={classes.acoes}>
          <Button
            variant="outlined"
            color="primary"
            size="small"
            onClick={() => salvarCor(cor)}
            disabled={!corMudou || salvandoCor}
          >
            Salvar cor
          </Button>
          {corSalva && (
            <Button
              variant="outlined"
              size="small"
              onClick={() => salvarCor(null)}
              disabled={salvandoCor}
            >
              Voltar ao padrão
            </Button>
          )}
          {salvandoCor && <CircularProgress size={22} />}
        </div>
        <Typography className={classes.ajuda}>
          Vale para a faixa do cabeçalho, os títulos e o total do PDF. Cor
          clara funciona: o texto da faixa fica escuro e os títulos são
          escurecidos no mesmo tom para continuarem legíveis no papel branco.
        </Typography>
        <Divider style={{ margin: "20px 0 16px" }} />
        <ServiceOrderBrandingSection open={open} />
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
