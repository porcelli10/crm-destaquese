import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";

import Box from "@material-ui/core/Box";
import Checkbox from "@material-ui/core/Checkbox";
import Chip from "@material-ui/core/Chip";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Grid from "@material-ui/core/Grid";
import MenuItem from "@material-ui/core/MenuItem";
import Switch from "@material-ui/core/Switch";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import ButtonWithSpinner from "../ButtonWithSpinner";

const useStyles = makeStyles((theme) => ({
  legenda: {
    fontSize: "0.8125rem",
    lineHeight: 1.5,
    color: theme.palette.tintaSuave,
    marginBottom: theme.spacing(2),
  },
  /* Fundo claro fixo, tinta fixa junto — ver EmailIntegrationCard. */
  aviso: {
    background: "#FFF4E5",
    color: "#1A1A1A",
    border: "1px solid #FFD9A0",
    borderRadius: 6,
    padding: theme.spacing(1.5),
    fontSize: "0.8125rem",
    lineHeight: 1.6,
    marginBottom: theme.spacing(2),
  },
  variaveis: {
    display: "flex",
    flexWrap: "wrap",
    gap: theme.spacing(0.5),
    marginTop: theme.spacing(1),
    marginBottom: theme.spacing(2),
  },
  acoes: {
    display: "flex",
    gap: theme.spacing(1),
    marginTop: theme.spacing(2),
    flexWrap: "wrap",
  },
}));

const HORAS = Array.from({ length: 24 }, (_, h) => h);

/**
 * A mensagem de feliz aniversário.
 *
 * A data de nascimento fica no cadastro do contato; esta tela só decide o
 * texto, os canais e a hora.
 */
const BirthdayGreetingCard = () => {
  const classes = useStyles();

  const [ligado, setLigado] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [canais, setCanais] = useState({ whatsapp: true });
  const [hora, setHora] = useState(9);
  const [template, setTemplate] = useState("");
  const [variaveis, setVariaveis] = useState([]);
  const [aniversariantesHoje, setAniversariantesHoje] = useState(0);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);

  const aplicar = (data) => {
    setLigado(Boolean(data.ligado));
    setMensagem(data.mensagem || "");
    setCanais(data.canais || {});
    setHora(data.hora ?? 9);
    setTemplate(data.template || "");
    setVariaveis(data.variaveis || []);
    setAniversariantesHoje(data.aniversariantesHoje || 0);
  };

  useEffect(() => {
    const buscar = async () => {
      try {
        const { data } = await api.get("/birthday-settings");
        aplicar(data);
      } catch (err) {
        toastError(err);
      } finally {
        setCarregando(false);
      }
    };

    buscar();
  }, []);

  const salvar = async () => {
    setSalvando(true);

    try {
      const { data } = await api.put("/birthday-settings", {
        ligado,
        mensagem,
        canais,
        hora: Number(hora),
        template,
      });
      aplicar(data);
      toast.success("Aniversário salvo.");
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  if (carregando) return null;

  return (
    <Box>
      <Typography className={classes.legenda}>
        No dia do aniversário do cliente, o CRM manda uma mensagem sozinho. A
        data fica no cadastro do contato, em <strong>Contatos</strong> — e é por
        lá que ela é preenchida.
      </Typography>

      {/*
        O campo de data de nascimento acabou de existir, então a base nasce sem
        nenhuma. Sem este aviso, o admin liga, não acontece nada, e conclui que
        está quebrado — quando o que falta é o cadastro.
      */}
      {ligado && aniversariantesHoje === 0 && (
        <div className={classes.aviso}>
          Nenhum contato faz aniversário hoje. Se você acabou de ligar isto,
          lembre que a data de nascimento precisa estar preenchida no cadastro
          de cada cliente — ela não vem do WhatsApp.
        </div>
      )}

      <FormControlLabel
        control={
          <Switch
            color="primary"
            checked={ligado}
            onChange={(e) => setLigado(e.target.checked)}
          />
        }
        label={
          ligado
            ? "Mandar mensagem de aniversário"
            : "Mensagem de aniversário desligada"
        }
      />

      <Box mt={2}>
        <Typography className={classes.legenda}>Por onde enviar</Typography>

        {["whatsapp", "email", "sms"].map((canal) => (
          <FormControlLabel
            key={canal}
            control={
              <Checkbox
                color="primary"
                checked={Boolean(canais[canal])}
                onChange={(e) =>
                  setCanais((atual) => ({
                    ...atual,
                    [canal]: e.target.checked,
                  }))
                }
              />
            }
            label={
              canal === "whatsapp"
                ? "WhatsApp"
                : canal === "email"
                ? "E-mail"
                : "SMS"
            }
          />
        ))}

        <Typography className={classes.legenda}>
          A mensagem sai por <strong>um</strong> canal só — o primeiro que
          entregar. Parabéns chegando por WhatsApp, e-mail e SMS ao mesmo tempo
          lê como robô, que é o oposto do que a mensagem existe para fazer.
        </Typography>
      </Box>

      <Grid container spacing={2}>
        <Grid item xs={12} sm={3}>
          <Tooltip title="No horário da loja (Brasília).">
            <TextField
              select
              fullWidth
              variant="outlined"
              size="small"
              label="Hora do envio"
              value={hora}
              onChange={(e) => setHora(e.target.value)}
            >
              {HORAS.map((h) => (
                <MenuItem key={h} value={h}>
                  {String(h).padStart(2, "0")}:00
                </MenuItem>
              ))}
            </TextField>
          </Tooltip>
        </Grid>

        <Grid item xs={12} sm={5}>
          <TextField
            fullWidth
            variant="outlined"
            size="small"
            label="Template do WhatsApp (opcional)"
            placeholder="feliz_aniversario"
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
            helperText={
              canais.whatsapp && !template
                ? "Sem template, alcança só quem escreveu nas últimas 24h"
                : " "
            }
          />
        </Grid>
      </Grid>

      <Box mt={2}>
        <TextField
          fullWidth
          multiline
          minRows={3}
          variant="outlined"
          label="Mensagem"
          value={mensagem}
          onChange={(e) => setMensagem(e.target.value)}
          helperText="Em branco, volta ao texto padrão."
        />

        <div className={classes.variaveis}>
          {variaveis.map((v) => (
            <Tooltip key={v.key} title={v.label}>
              <Chip size="small" label={v.key} variant="outlined" />
            </Tooltip>
          ))}
        </div>

        <Typography className={classes.legenda}>
          Evite acento se você usa SMS: um único caractere acentuado corta o
          limite da mensagem de 160 para 70 caracteres, e o envio passa a custar
          o dobro.
        </Typography>
      </Box>

      <div className={classes.acoes}>
        <ButtonWithSpinner
          variant="contained"
          color="primary"
          loading={salvando}
          onClick={salvar}
        >
          Salvar
        </ButtonWithSpinner>
      </div>
    </Box>
  );
};

export default BirthdayGreetingCard;
