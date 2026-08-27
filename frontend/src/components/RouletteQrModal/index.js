import React, { useRef, useCallback } from "react";
import { toast } from "react-toastify";
import QRCode from "react-qr-code";

import { makeStyles } from "@material-ui/core/styles";
import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import Typography from "@material-ui/core/Typography";
import PrintOutlinedIcon from "@material-ui/icons/PrintOutlined";
import FileCopyOutlinedIcon from "@material-ui/icons/FileCopyOutlined";

const useStyles = makeStyles((theme) => ({
  cartaz: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: theme.spacing(2),
    padding: theme.spacing(3),
    // Fundo BRANCO fixo, e não `superficie`: este bloco é o que vai para a
    // impressora, e no modo escuro um QR claro sobre papel escuro sai
    // ilegível — impressora nenhuma respeita tema.
    backgroundColor: "#FFFFFF",
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 12,
  },
  chamada: {
    fontSize: "1.25rem",
    fontWeight: 800,
    textAlign: "center",
    color: "#1A1A1A",
  },
  loja: {
    fontSize: "0.875rem",
    textAlign: "center",
    color: "#6B6B6B",
  },
  link: {
    width: "100%",
    marginTop: theme.spacing(2),
    padding: theme.spacing(1.5),
    borderRadius: 8,
    backgroundColor: theme.palette.superficie2,
    fontFamily: "monospace",
    fontSize: "0.8125rem",
    wordBreak: "break-all",
    color: theme.palette.text.primary,
  },
}));

/**
 * O QR code da campanha, pronto para imprimir e colar no balcão.
 *
 * O endereço vem do NAVEGADOR (`window.location.origin`), e não de uma
 * variável de build. É o mesmo painel de onde o admin está lendo, então o
 * endereço está certo por construção — inclusive na segunda VPS, que serve
 * outro domínio. Uma `REACT_APP_*` esquecida no build sairia como `undefined`
 * dentro do QR, e o cartaz iria para a parede sem ninguém notar até o primeiro
 * cliente escanear.
 */
const RouletteQrModal = ({ open, onClose, roulette }) => {
  const classes = useStyles();
  const cartazRef = useRef(null);

  const url = roulette
    ? `${window.location.origin}/roleta/${roulette.token}`
    : "";

  const copiar = useCallback(() => {
    /*
     * A área de transferência não existe em contexto inseguro (http) nem em
     * alguns navegadores embutidos. Sem a guarda, o `.then` cairia sobre
     * `undefined` e o clique viraria um erro de JavaScript — pior do que o
     * botão não fazer nada.
     */
    if (!navigator.clipboard) {
      toast.info("Selecione o link abaixo e copie à mão.");
      return;
    }

    navigator.clipboard.writeText(url).then(
      () => toast.success("Link copiado."),
      () => toast.error("Não deu para copiar. Selecione o link à mão.")
    );
  }, [url]);

  /*
   * Imprime numa janela nova em vez de chamar `window.print()` na página.
   *
   * O painel inteiro tem sidebar, barra superior e o próprio diálogo; mandar
   * a página para a impressora sairia com tudo isso em volta, e o QR pequeno
   * num canto. Aqui vai só o cartaz.
   */
  const imprimir = useCallback(() => {
    const conteudo = cartazRef.current?.innerHTML;
    if (!conteudo) return;

    const janela = window.open("", "_blank", "width=600,height=800");
    if (!janela) {
      toast.error("O navegador bloqueou a janela de impressão.");
      return;
    }

    janela.document.write(
      `<html><head><title>Roleta premiada</title></head>
       <body style="margin:0;display:flex;align-items:center;justify-content:center;
                    min-height:100vh;font-family:sans-serif;text-align:center">
         <div style="padding:24px">${conteudo}</div>
       </body></html>`
    );
    janela.document.close();
    // `onload` porque o SVG do QR precisa estar desenhado antes de imprimir —
    // chamar direto sai com o quadrado em branco em alguns navegadores.
    janela.onload = () => {
      janela.focus();
      janela.print();
    };
  }, []);

  if (!roulette) return null;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>QR code da roleta</DialogTitle>

      <DialogContent dividers>
        <div ref={cartazRef}>
          <div className={classes.cartaz}>
            <Typography className={classes.chamada}>
              {roulette.title}
            </Typography>
            {/*
              `level="M"` e não "L": o cartaz vive num balcão, e o papel
              amassa, mancha e desbota. O nível médio recupera até 15% do
              código danificado, ao custo de um desenho um pouco mais denso.
            */}
            <QRCode value={url} size={220} level="M" />
            <Typography className={classes.loja}>
              Aponte a câmera e gire a roleta
            </Typography>
          </div>
        </div>

        <div className={classes.link}>{url}</div>
      </DialogContent>

      <DialogActions>
        <Button startIcon={<FileCopyOutlinedIcon />} onClick={copiar}>
          Copiar link
        </Button>
        <Button
          startIcon={<PrintOutlinedIcon />}
          onClick={imprimir}
          color="primary"
          variant="contained"
        >
          Imprimir
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default RouletteQrModal;
