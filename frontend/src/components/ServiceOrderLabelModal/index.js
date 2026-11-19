import React, { useCallback, useRef } from "react";
import QRCode from "react-qr-code";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import PrintOutlinedIcon from "@material-ui/icons/PrintOutlined";

import { toast } from "react-toastify";
import { makeStyles } from "@material-ui/core/styles";
import { formatOrderNumber } from "../../helpers/serviceOrders";

const useStyles = makeStyles(() => ({
  // Prévia na tela. A impressão usa o MESMO HTML (innerHTML), mas numa janela
  // nova, para sair só a etiqueta — sem sidebar nem o diálogo em volta.
  etiqueta: {
    width: 240,
    margin: "0 auto",
    padding: 10,
    border: "1px dashed #bbb",
    fontFamily: "sans-serif",
    color: "#000",
    boxSizing: "border-box",
  },
}));

const formatarData = (valor) => {
  if (!valor) return "";
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("pt-BR");
};

const corta = (texto, n) =>
  texto && texto.length > n ? `${texto.slice(0, n)}…` : texto || "";

/**
 * Etiqueta da O.S. para colar no aparelho (2026-11-19).
 *
 * Impressora térmica de balcão: layout estreito (~58mm), número da O.S. grande,
 * cliente, aparelho, defeito e um QR do link público de acompanhamento
 * (`/os/<token>`). Imprime numa janela nova (padrão do `RouletteQrModal`) para
 * sair só a etiqueta; o navegador escolhe a impressora e o tamanho do papel.
 */
const ServiceOrderLabelModal = ({ order, nomeDaLoja, onClose }) => {
  const classes = useStyles();
  const etiquetaRef = useRef(null);

  const aparelho = order
    ? [order.equipmentType, order.brand, order.model]
        .filter(Boolean)
        .join(" ")
    : "";

  const linkPublico =
    order && order.publicToken
      ? `${window.location.origin}/os/${order.publicToken}`
      : "";

  const imprimir = useCallback(() => {
    const conteudo = etiquetaRef.current?.innerHTML;
    if (!conteudo) return;

    const janela = window.open("", "_blank", "width=420,height=640");
    if (!janela) {
      toast.error("O navegador bloqueou a janela de impressão.");
      return;
    }

    janela.document.write(
      `<html><head><title>Etiqueta O.S.</title>
         <style>
           @page { size: 58mm auto; margin: 2mm; }
           * { box-sizing: border-box; }
           body { margin: 0; font-family: sans-serif; color: #000; }
           .wrap { width: 54mm; padding: 2mm; }
         </style>
       </head>
       <body><div class="wrap">${conteudo}</div></body></html>`
    );
    janela.document.close();
    // `onload` porque o SVG do QR precisa estar desenhado antes de imprimir —
    // chamar direto sai com o quadrado em branco em alguns navegadores.
    janela.onload = () => {
      janela.focus();
      janela.print();
    };
  }, []);

  if (!order) return null;

  return (
    <Dialog open={!!order} onClose={onClose} maxWidth="xs">
      <DialogTitle>Etiqueta da O.S.</DialogTitle>

      <DialogContent dividers>
        <div ref={etiquetaRef}>
          <div className={classes.etiqueta}>
            {nomeDaLoja && (
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  textAlign: "center",
                  textTransform: "uppercase",
                  marginBottom: 2,
                }}
              >
                {nomeDaLoja}
              </div>
            )}
            <div
              style={{
                fontSize: 22,
                fontWeight: 800,
                textAlign: "center",
                lineHeight: 1.1,
              }}
            >
              O.S. {formatOrderNumber(order.number)}
            </div>
            {order.openedAt || order.createdAt ? (
              <div style={{ fontSize: 10, textAlign: "center", marginBottom: 4 }}>
                Entrada: {formatarData(order.openedAt || order.createdAt)}
              </div>
            ) : null}

            <div style={{ fontSize: 12, fontWeight: 700 }}>
              {order.customerName || order.contact?.name || "Sem nome"}
            </div>
            {(order.customerPhone || order.contact?.number) && (
              <div style={{ fontSize: 11 }}>
                {order.customerPhone || order.contact?.number}
              </div>
            )}
            {aparelho && (
              <div style={{ fontSize: 11, marginTop: 2 }}>{aparelho}</div>
            )}
            {order.reportedIssue && (
              <div style={{ fontSize: 10, marginTop: 2 }}>
                {corta(order.reportedIssue, 80)}
              </div>
            )}

            {linkPublico && (
              <div style={{ textAlign: "center", marginTop: 6 }}>
                <QRCode value={linkPublico} size={96} level="M" />
                <div style={{ fontSize: 8, marginTop: 2 }}>
                  Acompanhe pela câmera
                </div>
              </div>
            )}
          </div>
        </div>
      </DialogContent>

      <DialogActions>
        <Button onClick={onClose}>Fechar</Button>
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

export default ServiceOrderLabelModal;
