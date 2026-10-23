import React from "react";

import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import MediaAssetPicker from "../MediaAssetPicker";
import { cardsDoTemplate, variaveisDe } from "../../helpers/carrosselDeTemplate";

const useStyles = makeStyles((theme) => ({
  card: {
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 8,
    padding: theme.spacing(1.5),
    marginBottom: theme.spacing(1.5),
    background: theme.palette.superficie,
  },
  texto: {
    whiteSpace: "pre-wrap",
    fontSize: "0.8125rem",
    color: theme.palette.tintaSuave,
    margin: theme.spacing(0.5, 0, 1.5),
  },
  campo: { marginTop: theme.spacing(1.5) },
  dica: { display: "block", marginBottom: theme.spacing(1.5), color: theme.palette.text.secondary },
}));

/**
 * Os cards de um template de carrossel na hora de ENVIAR: a mídia de cada um
 * (vazio = a da criação, guardada no CRM; ou uma da biblioteca) e as variáveis
 * do texto do card. O texto principal continua no `TemplateVariables`, porque
 * é o BODY de sempre.
 *
 * Uma implementação para os dois lugares que mandam carrossel — o botão
 * Template e a campanha. Duas divergiriam justamente no que o cliente recebe.
 *
 * `valores[i]` = `{ mediaAssetId, variaveis: { "1": "…" } }`.
 */
const CarrosselDoEnvio = ({ template, valores, onChange }) => {
  const classes = useStyles();
  const cards = cardsDoTemplate(template);
  if (!cards.length) return null;

  const setCard = (i, parcial) =>
    onChange(cards.map((_, idx) => (idx === i ? { ...(valores[idx] || {}), ...parcial } : valores[idx] || {})));

  return (
    <div>
      <Typography variant="subtitle2">Cards ({cards.length})</Typography>
      <Typography variant="caption" className={classes.dica}>
        Sem escolher, cada card sai com a mídia usada na criação do template. Para trocar, escolha
        outra da biblioteca — do mesmo tipo ({cards[0].formato === "VIDEO" ? "vídeo" : "imagem"}).
      </Typography>
      {cards.map((card, i) => {
        const vars = variaveisDe(card.texto);
        const tipo = card.formato === "VIDEO" ? "video" : "image";
        return (
          <div key={i} className={classes.card}>
            <Typography variant="subtitle2">Card {i + 1}</Typography>
            {card.texto && <div className={classes.texto}>{card.texto}</div>}
            <MediaAssetPicker
              value={valores[i]?.mediaAssetId || ""}
              mediaType={tipo}
              label={tipo === "video" ? "Vídeo (vazio = o da criação)" : "Imagem (vazio = a da criação)"}
              onChange={(id) => setCard(i, { mediaAssetId: id || null })}
            />
            {vars.map((v) => (
              <TextField
                key={v}
                className={classes.campo}
                label={`Variável {{${v}}} do card`}
                variant="outlined"
                size="small"
                fullWidth
                value={valores[i]?.variaveis?.[v] || ""}
                onChange={(e) =>
                  setCard(i, { variaveis: { ...(valores[i]?.variaveis || {}), [v]: e.target.value } })
                }
              />
            ))}
          </div>
        );
      })}
    </div>
  );
};

export default CarrosselDoEnvio;
