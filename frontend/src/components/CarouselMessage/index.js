import React from "react";

import { makeStyles } from "@material-ui/core/styles";

/**
 * O template de CARROSSEL na conversa: o texto principal (que é o corpo da
 * mensagem) e os cards lado a lado, com a mídia que o cliente recebeu.
 *
 * Os cards vêm de `Messages.dataJson` (`{ carrossel: [...] }`), gravado pelo
 * envio. `arquivo` é só o nome em `public/`, como `Message.mediaUrl` — a URL é
 * montada aqui, porque o host do backend difere entre as VPS.
 */
const useStyles = makeStyles((theme) => ({
  cards: {
    display: "flex",
    gap: theme.spacing(1),
    overflowX: "auto",
    marginTop: theme.spacing(1),
    paddingBottom: theme.spacing(0.5),
    maxWidth: 520,
  },
  card: {
    flex: "0 0 170px",
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 8,
    background: theme.palette.superficie,
    overflow: "hidden",
    whiteSpace: "pre-wrap",
  },
  midia: {
    width: "100%",
    height: 110,
    objectFit: "cover",
    display: "block",
    background: theme.palette.superficie3,
  },
  semMidia: {
    height: 110,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    background: theme.palette.superficie3,
    color: theme.palette.tintaSuave,
    fontSize: "0.75rem",
  },
  texto: { padding: theme.spacing(1), fontSize: "0.8125rem" },
  botao: {
    borderTop: `1px solid ${theme.palette.borda}`,
    padding: theme.spacing(0.75),
    textAlign: "center",
    fontSize: "0.8125rem",
    fontWeight: 600,
    color: theme.palette.primary.main,
    display: "block",
    textDecoration: "none",
  },
}));

/** Os cards guardados na mensagem, ou null quando ela não é um carrossel. */
export const cardsDaMensagem = (message) => {
  if (!message?.dataJson) return null;
  try {
    const dados = JSON.parse(message.dataJson);
    return Array.isArray(dados?.carrossel) && dados.carrossel.length ? dados.carrossel : null;
  } catch (e) {
    return null;
  }
};

const urlDoArquivo = (arquivo) =>
  arquivo ? `${process.env.REACT_APP_BACKEND_URL}/public/${encodeURIComponent(arquivo)}` : null;

const CarouselMessage = ({ cards, corpo }) => {
  const classes = useStyles();
  return (
    <div>
      {corpo && <div>{corpo}</div>}
      <div className={classes.cards}>
        {cards.map((card, i) => {
          const url = urlDoArquivo(card.arquivo);
          return (
            <div key={i} className={classes.card}>
              {url && card.formato === "VIDEO" ? (
                <video className={classes.midia} src={url} controls preload="metadata" />
              ) : url ? (
                <img className={classes.midia} src={url} alt={`Card ${i + 1}`} loading="lazy" />
              ) : (
                <div className={classes.semMidia}>card {i + 1}</div>
              )}
              {card.texto && <div className={classes.texto}>{card.texto}</div>}
              {(card.botoes || []).map((b, j) =>
                b.tipo === "URL" && b.url ? (
                  <a
                    key={j}
                    className={classes.botao}
                    href={b.url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {b.texto}
                  </a>
                ) : (
                  <div key={j} className={classes.botao}>
                    {b.texto}
                  </div>
                )
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default CarouselMessage;
