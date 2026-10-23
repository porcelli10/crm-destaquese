import React from "react";

import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import MediaAssetPicker from "../MediaAssetPicker";
import CampaignTemplateVariables from "../CampaignTemplateVariables";
import { cardsDoTemplate } from "../../helpers/carrosselDeTemplate";

const useStyles = makeStyles((theme) => ({
  bloco: { marginTop: theme.spacing(1.5) },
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
  dica: { display: "block", marginBottom: theme.spacing(1.5), color: theme.palette.text.secondary },
}));

/**
 * Os cards de um template de CARROSSEL numa campanha: a mídia de cada um
 * (vazio = a da criação) e as variáveis do texto do card, configuradas uma vez
 * e resolvidas contato a contato — o mesmo `CampaignTemplateVariables` do texto
 * principal, com o texto do card no lugar do corpo.
 *
 * `valores[i]` = `{ mediaAssetId, variaveis: { "1": { origem, campo, padrao } } }`.
 */
const CampaignCarouselCards = ({
  template,
  valores = [],
  onChange,
  disabled = false,
  totalDoPublico = null,
  semNomeNoPublico = null,
}) => {
  const classes = useStyles();
  const cards = cardsDoTemplate(template);
  if (!cards.length) return null;

  const setCard = (i, parcial) =>
    onChange(cards.map((_, idx) => (idx === i ? { ...(valores[idx] || {}), ...parcial } : valores[idx] || { mediaAssetId: null, variaveis: {} })));

  return (
    <div className={classes.bloco}>
      <Typography variant="subtitle2">Cards do carrossel ({cards.length})</Typography>
      <Typography variant="caption" className={classes.dica}>
        Sem escolher, cada card sai com a mídia usada na criação do template. Cada mídia sobe à Meta
        uma vez e vale para todo o público.
      </Typography>
      {cards.map((card, i) => {
        const tipo = card.formato === "VIDEO" ? "video" : "image";
        return (
          <div key={i} className={classes.card}>
            <Typography variant="subtitle2">Card {i + 1}</Typography>
            {card.texto && <div className={classes.texto}>{card.texto}</div>}
            {!disabled && (
              <MediaAssetPicker
                value={valores[i]?.mediaAssetId || ""}
                mediaType={tipo}
                label={tipo === "video" ? "Vídeo (vazio = o da criação)" : "Imagem (vazio = a da criação)"}
                onChange={(id) => setCard(i, { mediaAssetId: id || null })}
              />
            )}
            <CampaignTemplateVariables
              template={{ components: [{ type: "BODY", text: card.texto }] }}
              valores={valores[i]?.variaveis || {}}
              onChange={(v) => setCard(i, { variaveis: v })}
              disabled={disabled}
              totalDoPublico={totalDoPublico}
              semNomeNoPublico={semNomeNoPublico}
            />
          </div>
        );
      })}
    </div>
  );
};

export default CampaignCarouselCards;
