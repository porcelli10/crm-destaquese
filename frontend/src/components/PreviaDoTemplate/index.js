import React from "react";

import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";
import InsertDriveFileOutlinedIcon from "@material-ui/icons/InsertDriveFileOutlined";

const useStyles = makeStyles((theme) => ({
  area: {
    marginTop: theme.spacing(1.5),
    padding: theme.spacing(1.5),
    borderRadius: 8,
    backgroundColor: theme.palette.superficie3,
  },
  balao: {
    maxWidth: 340,
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: theme.palette.superficie,
    border: `1px solid ${theme.palette.borda}`,
  },
  midia: {
    display: "block",
    width: "100%",
    maxHeight: 220,
    objectFit: "cover",
    backgroundColor: theme.palette.superficie2,
  },
  midiaSemPrevia: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
    padding: theme.spacing(1.5),
    backgroundColor: theme.palette.superficie2,
    color: theme.palette.tintaSuave,
    fontSize: 13,
    wordBreak: "break-all",
  },
  semMidia: {
    padding: theme.spacing(2),
    textAlign: "center",
    color: theme.palette.tintaSuave,
    backgroundColor: theme.palette.superficie2,
    fontSize: 13,
  },
  corpo: {
    padding: theme.spacing(1, 1.5),
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
    fontSize: 14,
    color: theme.palette.tinta,
  },
  rodape: {
    padding: theme.spacing(0, 1.5, 1),
    fontSize: 12,
    color: theme.palette.tintaFraca,
  },
  botoes: {
    borderTop: `1px solid ${theme.palette.borda}`,
  },
  botao: {
    padding: theme.spacing(0.75),
    textAlign: "center",
    fontSize: 14,
    fontWeight: 600,
    color: theme.palette.primary.main,
    "& + &": {
      borderTop: `1px solid ${theme.palette.borda}`,
    },
  },
}));

/**
 * A mensagem como o cliente vai vê-la: cabeçalho de mídia, texto, rodapé e
 * botões do template.
 *
 * É uma PRÉVIA, e diz isso no que mostra: o que vem do contato aparece como
 * marcador entre colchetes, nunca como um nome inventado — afirmar um nome
 * seria dizer que existe um envio que não existe. Existe para quem monta a
 * campanha conferir, antes de disparar para milhares de pessoas, que a imagem
 * é a certa e que o texto lê bem com as variáveis no lugar.
 *
 * `tipoDeMidia` é o que o template PEDE (`image` | `video` | `document` | nulo)
 * e `midia` é o arquivo escolhido na biblioteca. Pedir e não ter é mostrado: é o
 * que a Meta recusaria contato a contato.
 */
const PreviaDoTemplate = ({ texto, rodape, botoes = [], tipoDeMidia, midia }) => {
  const classes = useStyles();

  const cabecalho = () => {
    if (!tipoDeMidia) return null;

    if (!midia) {
      return (
        <div className={classes.semMidia}>
          Este template leva {rotuloDoTipo(tipoDeMidia)} no cabeçalho — escolha o
          arquivo.
        </div>
      );
    }

    if (tipoDeMidia === "image") {
      return <img src={midia.fileName} alt={midia.name} className={classes.midia} />;
    }

    if (tipoDeMidia === "video") {
      return (
        <video src={midia.fileName} className={classes.midia} muted controls={false} />
      );
    }

    return (
      <div className={classes.midiaSemPrevia}>
        <InsertDriveFileOutlinedIcon fontSize="small" />
        <span>{midia.name}</span>
      </div>
    );
  };

  return (
    <div className={classes.area} aria-label="Prévia da mensagem">
      <Typography variant="caption" color="textSecondary" display="block" style={{ marginBottom: 6 }}>
        Prévia — o que vem do contato aparece entre [colchetes]
      </Typography>
      <div className={classes.balao}>
        {cabecalho()}
        {texto ? <div className={classes.corpo}>{texto}</div> : null}
        {rodape ? <div className={classes.rodape}>{rodape}</div> : null}
        {botoes.length > 0 && (
          <div className={classes.botoes}>
            {botoes.map((b) => (
              <div key={b} className={classes.botao}>
                {b}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

const rotuloDoTipo = (tipo) =>
  ({ image: "uma imagem", video: "um vídeo", document: "um PDF" }[tipo] || "uma mídia");

export default PreviaDoTemplate;
