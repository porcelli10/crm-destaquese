import React, { useEffect, useRef, useState } from "react";

import Button from "@material-ui/core/Button";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import CircularProgress from "@material-ui/core/CircularProgress";
import { makeStyles } from "@material-ui/core/styles";
import PhotoCameraOutlinedIcon from "@material-ui/icons/PhotoCameraOutlined";
import AddPhotoAlternateOutlinedIcon from "@material-ui/icons/AddPhotoAlternateOutlined";
import CloseIcon from "@material-ui/icons/Close";
import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import reduzirFoto from "../../helpers/reduzirFoto";
import { MAX_FOTOS_POR_ETAPA, enviarFotos } from "../../helpers/aparelhosUsados";

const useStyles = makeStyles((theme) => ({
  grade: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))",
    gap: theme.spacing(1),
    marginTop: theme.spacing(1),
  },
  miniatura: {
    position: "relative",
    paddingTop: "100%",
    borderRadius: 8,
    overflow: "hidden",
    border: `1px solid ${theme.palette.borda}`,
    backgroundColor: theme.palette.superficie2,
    cursor: "pointer",
  },
  imagem: { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" },
  apagar: {
    position: "absolute",
    top: 2,
    right: 2,
    padding: 3,
    backgroundColor: "rgba(0,0,0,0.55)",
    color: "#FFFFFF",
    "&:hover": { backgroundColor: "rgba(0,0,0,0.75)" },
  },
  botoes: { display: "flex", flexWrap: "wrap", gap: theme.spacing(1), alignItems: "center" },
  dica: { fontSize: 12, color: theme.palette.text.secondary },
  video: { width: "100%", maxHeight: "60vh", backgroundColor: "#000", borderRadius: 8 },
}));

const MOTIVOS = {
  ERR_IMAGE_INVALID: "Esse arquivo não abre como imagem aqui (foto HEIC do iPhone?). Tire a foto pela câmera ou envie em JPG/PNG.",
  ERR_IMAGE_RESIZE_FAILED: "Não foi possível preparar a foto. Tente de novo.",
};

/** Celular e tablet abrem a câmera pelo próprio campo de arquivo. */
const ehToque = () =>
  typeof window !== "undefined" && window.matchMedia && window.matchMedia("(pointer: coarse)").matches;

/**
 * Fotos do aparelho numa etapa (compra ou venda).
 *
 * Dois modos:
 * - PENDENTE (`onPendentes`): o aparelho ainda não existe ou a venda ainda não
 *   foi registrada. As fotos ficam no navegador e quem chama sobe depois
 *   (`enviarFotos`), antes de gerar o termo.
 * - DIRETO (`aparelhoId` + `onAtualizado`): cada foto sobe na hora.
 *
 * "Tirar foto" abre a câmera no celular e a webcam no computador; sem webcam,
 * cai no seletor de arquivo. Toda foto é reduzida no navegador antes de subir.
 */
const UsedDevicePhotos = ({
  etapa,
  salvas = [],
  pendentes,
  onPendentes,
  aparelhoId,
  onAtualizado,
  podeAdicionar = true,
  podeApagar = () => false,
  dica,
}) => {
  const classes = useStyles();
  const modoPendente = typeof onPendentes === "function";
  const lista = modoPendente ? pendentes || [] : salvas;

  const inputCamera = useRef(null);
  const inputGaleria = useRef(null);
  const video = useRef(null);
  const [webcam, setWebcam] = useState(null); // MediaStream
  const [ocupado, setOcupado] = useState(false);

  const resta = MAX_FOTOS_POR_ETAPA - lista.length;

  useEffect(() => {
    if (webcam && video.current) video.current.srcObject = webcam;
  }, [webcam]);

  useEffect(() => () => webcam && webcam.getTracks().forEach((t) => t.stop()), [webcam]);

  const receber = async (origens) => {
    if (!origens.length) return;
    if (origens.length > resta) {
      toast.error(resta > 0 ? `Cabem mais ${resta} foto(s) nesta etapa.` : `Máximo de ${MAX_FOTOS_POR_ETAPA} fotos por etapa.`);
      return;
    }
    setOcupado(true);
    try {
      const blobs = [];
      for (const o of origens) {
        try {
          blobs.push(await reduzirFoto(o));
        } catch (err) {
          toast.error(MOTIVOS[err.message] || MOTIVOS.ERR_IMAGE_RESIZE_FAILED);
        }
      }
      if (!blobs.length) return;
      if (modoPendente) {
        onPendentes([
          ...lista,
          ...blobs.map((blob) => ({
            chave: `${Date.now()}-${Math.random()}`,
            blob,
            url: URL.createObjectURL(blob),
          })),
        ]);
      } else {
        const data = await enviarFotos(aparelhoId, etapa, blobs);
        onAtualizado && onAtualizado(data);
        toast.success(blobs.length > 1 ? "Fotos salvas." : "Foto salva.");
      }
    } catch (err) {
      toastError(err);
    } finally {
      setOcupado(false);
    }
  };

  const escolheu = (e) => {
    const arquivos = Array.from(e.target.files || []);
    e.target.value = "";
    receber(arquivos);
  };

  const tirarFoto = async () => {
    if (ehToque() || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      inputCamera.current && inputCamera.current.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      setWebcam(stream);
    } catch (err) {
      // Sem webcam, ou permissão negada: o seletor de arquivo resolve.
      toast.info("Webcam indisponível. Escolha a foto do computador.");
      inputGaleria.current && inputGaleria.current.click();
    }
  };

  const fecharWebcam = () => {
    if (webcam) webcam.getTracks().forEach((t) => t.stop());
    setWebcam(null);
  };

  const capturar = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext("2d").drawImage(v, 0, 0);
    receber([canvas]);
  };

  const remover = async (foto) => {
    if (modoPendente) {
      URL.revokeObjectURL(foto.url);
      onPendentes(lista.filter((p) => p.chave !== foto.chave));
      return;
    }
    try {
      const { data } = await api.delete(`/used-devices/${aparelhoId}/photos/${foto.id}`);
      onAtualizado && onAtualizado(data);
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <div>
      {podeAdicionar && (
        <div className={classes.botoes}>
          <Button size="small" variant="outlined" color="primary" startIcon={<PhotoCameraOutlinedIcon />} onClick={tirarFoto} disabled={ocupado || resta <= 0}>
            Tirar foto
          </Button>
          <Button size="small" variant="outlined" color="primary" startIcon={<AddPhotoAlternateOutlinedIcon />} onClick={() => inputGaleria.current && inputGaleria.current.click()} disabled={ocupado || resta <= 0}>
            Escolher arquivo
          </Button>
          {ocupado && <CircularProgress size={18} />}
          <span className={classes.dica}>
            {dica || `Até ${MAX_FOTOS_POR_ETAPA} fotos. Elas saem no anexo do termo.`}
          </span>
          <input ref={inputCamera} type="file" accept="image/*" capture="environment" hidden onChange={escolheu} />
          <input ref={inputGaleria} type="file" accept="image/*" multiple hidden onChange={escolheu} />
        </div>
      )}

      {lista.length > 0 ? (
        <div className={classes.grade}>
          {lista.map((foto) => (
            <div key={foto.id || foto.chave} className={classes.miniatura} onClick={() => foto.url && window.open(foto.url, "_blank", "noopener")}>
              <img src={foto.url} alt={`Foto do aparelho na ${etapa}`} className={classes.imagem} />
              {(modoPendente || podeApagar(foto)) && (
                <Tooltip title="Remover foto">
                  <IconButton
                    size="small"
                    className={classes.apagar}
                    aria-label="Remover foto"
                    onClick={(e) => {
                      e.stopPropagation();
                      remover(foto);
                    }}
                  >
                    <CloseIcon style={{ fontSize: 16 }} />
                  </IconButton>
                </Tooltip>
              )}
            </div>
          ))}
        </div>
      ) : (
        !podeAdicionar && <span className={classes.dica}>Nenhuma foto.</span>
      )}

      <Dialog open={Boolean(webcam)} onClose={fecharWebcam} maxWidth="sm" fullWidth>
        <DialogTitle>Tirar foto do aparelho</DialogTitle>
        <DialogContent>
          <video ref={video} autoPlay playsInline muted className={classes.video} />
        </DialogContent>
        <DialogActions>
          <Button onClick={fecharWebcam}>Fechar</Button>
          <Button variant="contained" color="primary" startIcon={<PhotoCameraOutlinedIcon />} onClick={capturar} disabled={ocupado || resta <= 0}>
            Capturar
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
};

export default UsedDevicePhotos;
