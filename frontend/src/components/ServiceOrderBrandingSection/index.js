import React, { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";

import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";
import { makeStyles } from "@material-ui/core/styles";

import PublishOutlinedIcon from "@material-ui/icons/PublishOutlined";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import reduzirFoto from "../../helpers/reduzirFoto";

/*
 * A apresentação da loja na O.S.: foto da fachada, foto do responsável e um
 * texto de venda. Sai no PDF (depois do conteúdo da O.S., antes do termo) e na
 * página pública de acompanhamento. Os tetos são os do backend
 * (`helpers/apresentacaoDaLoja.ts`) — o texto entra numa faixa do PDF.
 *
 * A foto é reduzida no navegador antes de subir (o PDF embute a imagem como
 * está e vai ao cliente pelo WhatsApp).
 */
const LIMITES = { title: 80, text: 600, ownerName: 60, ownerRole: 60 };

const useStyles = makeStyles((theme) => ({
  fotos: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
  },
  foto: {
    height: 120,
    borderRadius: 10,
    border: `1px dashed ${theme.palette.divider}`,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    backgroundColor: theme.palette.type === "light" ? "#FFFFFF" : "#282836",
    marginBottom: theme.spacing(0.5),
  },
  img: { maxWidth: "100%", maxHeight: "100%", objectFit: "contain" },
  imgDono: { width: 96, height: 96, borderRadius: "50%", objectFit: "cover" },
  acoes: { display: "flex", gap: theme.spacing(0.5), flexWrap: "wrap" },
}));

const urlDe = (nome) =>
  nome ? `${process.env.REACT_APP_BACKEND_URL}/public/${encodeURIComponent(nome)}` : null;

const BlocoDeFoto = ({ rotulo, nome, tipo, redonda, enviando, onEnviar, onRemover }) => {
  const classes = useStyles();
  const input = useRef(null);
  const url = urlDe(nome);
  return (
    <div>
      <Typography variant="caption" color="textSecondary">
        {rotulo}
      </Typography>
      <div className={classes.foto}>
        {url ? (
          <img src={url} alt={rotulo} className={redonda ? classes.imgDono : classes.img} />
        ) : (
          <Typography variant="caption" color="textSecondary">
            Sem foto
          </Typography>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg"
        hidden
        onChange={(e) => {
          const arquivo = e.target.files && e.target.files[0];
          e.target.value = "";
          if (arquivo) onEnviar(tipo, arquivo);
        }}
      />
      <div className={classes.acoes}>
        <Button
          size="small"
          startIcon={enviando ? <CircularProgress size={14} /> : <PublishOutlinedIcon />}
          disabled={enviando}
          onClick={() => input.current && input.current.click()}
        >
          {nome ? "Trocar" : "Enviar"}
        </Button>
        {nome && (
          <Button
            size="small"
            startIcon={<DeleteOutlineIcon />}
            disabled={enviando}
            onClick={() => onRemover(tipo)}
          >
            Remover
          </Button>
        )}
      </div>
    </div>
  );
};

const ServiceOrderBrandingSection = ({ open }) => {
  const classes = useStyles();
  const [dados, setDados] = useState(null);
  const [form, setForm] = useState({ title: "", text: "", ownerName: "", ownerRole: "" });
  const [enviando, setEnviando] = useState(null);
  const [salvando, setSalvando] = useState(false);

  const aplicar = (data) => {
    setDados(data);
    setForm({
      title: data.title || "",
      text: data.text || "",
      ownerName: data.ownerName || "",
      ownerRole: data.ownerRole || "",
    });
  };

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get("/service-orders/branding");
      aplicar(data);
    } catch (err) {
      toastError(err);
    }
  }, []);

  useEffect(() => {
    if (open) carregar();
  }, [open, carregar]);

  const enviarFoto = async (tipo, arquivo) => {
    setEnviando(tipo);
    try {
      let blob;
      try {
        blob = await reduzirFoto(arquivo);
      } catch (e) {
        toast.error("Não consegui abrir essa imagem. Envie em JPG ou PNG.");
        return;
      }
      const corpo = new FormData();
      corpo.append("file", blob, `${tipo}.jpg`);
      const { data } = await api.post(`/service-orders/branding/${tipo}`, corpo);
      setDados(data);
      toast.success("Foto salva.");
    } catch (err) {
      toastError(err);
    } finally {
      setEnviando(null);
    }
  };

  const removerFoto = async (tipo) => {
    setEnviando(tipo);
    try {
      const { data } = await api.delete(`/service-orders/branding/${tipo}`);
      setDados(data);
    } catch (err) {
      toastError(err);
    } finally {
      setEnviando(null);
    }
  };

  const salvarTextos = async () => {
    setSalvando(true);
    try {
      const { data } = await api.put("/service-orders/branding", form);
      aplicar(data);
      toast.success("Apresentação salva. As próximas O.S. já saem com ela.");
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  if (!dados) return <CircularProgress size={20} />;

  const campo = (nome, rotulo, extra = {}) => (
    <TextField
      label={rotulo}
      value={form[nome]}
      onChange={(e) => setForm((f) => ({ ...f, [nome]: e.target.value.slice(0, LIMITES[nome]) }))}
      variant="outlined"
      size="small"
      fullWidth
      margin="dense"
      helperText={`${form[nome].length}/${LIMITES[nome]}`}
      {...extra}
    />
  );

  const mudou =
    form.title !== (dados.title || "") ||
    form.text !== (dados.text || "") ||
    form.ownerName !== (dados.ownerName || "") ||
    form.ownerRole !== (dados.ownerRole || "");

  return (
    <div>
      <Typography variant="subtitle2" gutterBottom>
        Apresentação da loja
      </Typography>
      <Typography variant="body2" color="textSecondary" paragraph>
        Sai no fim do PDF da O.S. e na página de acompanhamento do cliente. Deixe em
        branco o que não quiser mostrar.
      </Typography>
      <div className={classes.fotos}>
        <BlocoDeFoto
          rotulo="Foto da fachada"
          nome={dados.facadeFile}
          tipo="facade"
          enviando={enviando === "facade"}
          onEnviar={enviarFoto}
          onRemover={removerFoto}
        />
        <BlocoDeFoto
          rotulo="Foto do responsável"
          nome={dados.ownerFile}
          tipo="owner"
          redonda
          enviando={enviando === "owner"}
          onEnviar={enviarFoto}
          onRemover={removerFoto}
        />
      </div>
      {campo("title", "Título", { placeholder: "Ex.: Sua assistência de confiança" })}
      {campo("text", "Texto de apresentação", {
        multiline: true,
        minRows: 3,
        placeholder:
          "Ex.: Há 10 anos consertando celulares em Manaus, com peças de qualidade e garantia de 90 dias.",
      })}
      {campo("ownerName", "Nome do responsável", { placeholder: "Ex.: Igor Silva" })}
      {campo("ownerRole", "Cargo", { placeholder: "Ex.: Fundador e técnico responsável" })}
      <Button
        variant="contained"
        color="primary"
        size="small"
        disabled={!mudou || salvando}
        onClick={salvarTextos}
        style={{ marginTop: 8 }}
      >
        {salvando ? "Salvando..." : "Salvar textos"}
      </Button>
    </div>
  );
};

export default ServiceOrderBrandingSection;
