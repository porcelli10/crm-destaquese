import React from "react";
import { makeStyles } from "@material-ui/core/styles";
import Typography from "@material-ui/core/Typography";

/*
 * O corpo de um comunicado do sistema. Texto simples com três marcações:
 *   linha em branco  → novo parágrafo
 *   "- " no começo   → item de lista
 *   **trecho**       → negrito
 * Tudo vira elemento React (nunca innerHTML): o texto vai para a tela de
 * todos os clientes.
 */

const useStyles = makeStyles((theme) => ({
  imagem: {
    display: "block",
    width: "100%",
    maxHeight: 280,
    objectFit: "cover",
    borderRadius: 8,
    marginBottom: theme.spacing(2),
    border: `1px solid ${theme.palette.borda || theme.palette.divider}`,
  },
  paragrafo: {
    color: theme.palette.tinta || theme.palette.text.primary,
    fontSize: 15,
    lineHeight: 1.6,
    margin: `0 0 ${theme.spacing(1.5)}px`,
    whiteSpace: "pre-line",
  },
  lista: {
    margin: `0 0 ${theme.spacing(1.5)}px`,
    paddingLeft: theme.spacing(2.5),
    color: theme.palette.tinta || theme.palette.text.primary,
    fontSize: 15,
    lineHeight: 1.6,
    "& li": { marginBottom: 4 },
  },
}));

const comNegrito = (linha, chave) =>
  linha.split(/(\*\*[^*]+\*\*)/g).map((pedaco, i) =>
    /^\*\*[^*]+\*\*$/.test(pedaco) ? (
      <strong key={`${chave}-${i}`}>{pedaco.slice(2, -2)}</strong>
    ) : (
      <React.Fragment key={`${chave}-${i}`}>{pedaco}</React.Fragment>
    )
  );

export const urlDaImagem = (mediaPath) =>
  mediaPath ? `${process.env.REACT_APP_BACKEND_URL}/public/${mediaPath}` : null;

const ConteudoDoComunicado = ({ comunicado }) => {
  const classes = useStyles();
  const blocos = String(comunicado?.text || "")
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  const imagem = comunicado?.previewImage || urlDaImagem(comunicado?.mediaPath);

  return (
    <div>
      {imagem && <img src={imagem} alt="" className={classes.imagem} />}
      {blocos.map((bloco, i) => {
        const linhas = bloco.split("\n");
        if (linhas.every((l) => /^\s*-\s+/.test(l))) {
          return (
            <ul key={i} className={classes.lista}>
              {linhas.map((l, j) => (
                <li key={j}>{comNegrito(l.replace(/^\s*-\s+/, ""), `${i}-${j}`)}</li>
              ))}
            </ul>
          );
        }
        return (
          <Typography key={i} component="p" className={classes.paragrafo}>
            {comNegrito(bloco, i)}
          </Typography>
        );
      })}
    </div>
  );
};

export default ConteudoDoComunicado;
