import React, { useCallback, useEffect, useRef, useState } from "react";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import FormControl from "@material-ui/core/FormControl";
import InputLabel from "@material-ui/core/InputLabel";
import MenuItem from "@material-ui/core/MenuItem";
import Select from "@material-ui/core/Select";
import Typography from "@material-ui/core/Typography";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
  linha: { display: "flex", gap: 8, alignItems: "flex-start" },
  ajuda: { marginTop: 4, display: "block" },
  previa: {
    marginTop: 8,
    maxHeight: 120,
    borderRadius: 6,
    border: `1px solid ${theme.palette.borda}`,
  },
}));

/**
 * Escolhe um arquivo da biblioteca de mídia da empresa, ou sobe um novo.
 *
 * O upload fica AQUI, e não numa tela separada: quem está montando o passo tem
 * o arquivo na mão naquele momento, e mandá-lo a outra tela para voltar depois
 * é o tipo de ida e volta que faz a pessoa desistir e colar um link no texto.
 *
 * A lista é filtrada por tipo quando quem chama pede — um passo de áudio não
 * deve oferecer PDF.
 */
const MediaAssetPicker = ({ value, onChange, mediaType, label = "Anexo" }) => {
  const classes = useStyles();
  const inputRef = useRef(null);

  const [assets, setAssets] = useState([]);
  const [subindo, setSubindo] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get("/funnels/media", {
        params: mediaType ? { mediaType } : {},
      });
      setAssets(data?.assets || []);
    } catch (err) {
      setAssets([]);
    }
  }, [mediaType]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const escolhido = assets.find((a) => a.id === Number(value)) || null;

  const handleUpload = async (e) => {
    const arquivo = e.target.files?.[0];

    // O input é zerado SEMPRE, e antes de qualquer await: sem isso, escolher o
    // mesmo arquivo duas vezes seguidas não dispara `onChange` de novo.
    e.target.value = "";

    if (!arquivo) return;

    const formData = new FormData();
    formData.append("file", arquivo);
    /*
     * O nome do arquivo vira o nome de exibição. É o que a pessoa acabou de
     * ver no seletor do sistema, então reconhecer é imediato — e ela pode
     * trocar depois. Pedir um nome ANTES do upload seria um passo a mais para
     * o caso comum.
     */
    formData.append("name", arquivo.name);

    setSubindo(true);

    try {
      const { data } = await api.post("/funnels/media", formData);
      await carregar();
      onChange(data.id);
      toast.success("Arquivo cadastrado.");
    } catch (err) {
      toastError(err);
    } finally {
      setSubindo(false);
    }
  };

  const handleRemover = async () => {
    if (!escolhido) return;

    try {
      await api.delete(`/funnels/media/${escolhido.id}`);
      onChange(null);
      await carregar();
      toast.success("Arquivo removido da biblioteca.");
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <div>
      <div className={classes.linha}>
        <FormControl variant="outlined" size="small" fullWidth>
          <InputLabel>{label}</InputLabel>
          <Select
            label={label}
            value={value || ""}
            onChange={(e) => onChange(e.target.value || null)}
          >
            <MenuItem value="">
              <em>Sem anexo</em>
            </MenuItem>
            {assets.map((a) => (
              <MenuItem key={a.id} value={a.id}>
                {a.name}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        <Button
          variant="outlined"
          color="primary"
          size="small"
          disabled={subindo}
          onClick={() => inputRef.current?.click()}
        >
          {subindo ? "Enviando..." : "Subir"}
        </Button>

        {escolhido && (
          <Tooltip title="Remover da biblioteca">
            <IconButton
              size="small"
              aria-label="Remover o arquivo da biblioteca"
              onClick={handleRemover}
            >
              <DeleteOutlineIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}

        <input
          ref={inputRef}
          type="file"
          hidden
          accept="image/*,audio/*,video/*,application/pdf"
          onChange={handleUpload}
        />
      </div>

      {/*
        A prévia só existe para imagem. Áudio teria de virar player e vídeo um
        <video> — e num editor de funil o que se quer conferir é "é esta arte
        mesmo?", que a miniatura responde.
      */}
      {escolhido?.mediaType === "image" && (
        <img
          src={escolhido.fileName}
          alt={escolhido.name}
          className={classes.previa}
        />
      )}

      {escolhido?.mediaType === "audio" && (
        <Typography
          variant="caption"
          color="textSecondary"
          className={classes.ajuda}
        >
          Vai como nota de voz, não como arquivo anexado.
        </Typography>
      )}

      <Typography
        variant="caption"
        color="textSecondary"
        className={classes.ajuda}
      >
        Até 16 MB — é o teto da Cloud API, e acima dele a Meta recusa o envio.
      </Typography>
    </div>
  );
};

export default MediaAssetPicker;
