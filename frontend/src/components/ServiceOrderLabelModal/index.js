import React, { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "react-qr-code";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import MenuItem from "@material-ui/core/MenuItem";
import PrintOutlinedIcon from "@material-ui/icons/PrintOutlined";

import { toast } from "react-toastify";
import { makeStyles } from "@material-ui/core/styles";
import { formatOrderNumber } from "../../helpers/serviceOrders";
import { barrasCode128 } from "../../helpers/code128";

const useStyles = makeStyles((theme) => ({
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
  opcoes: {
    display: "flex",
    gap: theme.spacing(1),
    flexWrap: "wrap",
    marginBottom: theme.spacing(2),
  },
  // A etiqueta de 40 x 25 mm em tamanho real fica pequena demais para
  // conferir; a prévia amplia 1,5×. O `transform` fica no elemento do ref, e a
  // impressão copia só o `innerHTML` — sai no tamanho real.
  previaPequena: {
    height: "calc(25mm * 1.5 + 8px)",
    display: "flex",
    justifyContent: "center",
  },
  ampliada: {
    transform: "scale(1.5)",
    transformOrigin: "top center",
    outline: "1px dashed #bbb",
    height: "25mm",
  },
}));

// O formato escolhido fica no navegador: o balcão usa sempre a mesma impressora.
const CHAVE_FORMATO = "osEtiquetaFormato";
const FORMATOS = ["qr58", "barras40x25"];

const lerFormato = () => {
  try {
    const salvo = window.localStorage.getItem(CHAVE_FORMATO);
    return FORMATOS.includes(salvo) ? salvo : "qr58";
  } catch {
    return "qr58";
  }
};

const gravarFormato = (formato) => {
  try {
    window.localStorage.setItem(CHAVE_FORMATO, formato);
  } catch {
    // Navegador sem armazenamento (aba anônima bloqueada): só não lembra.
  }
};

const formatarData = (valor) => {
  if (!valor) return "";
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("pt-BR");
};

const diaMes = (d) =>
  `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;

const formatarDiaMes = (valor) => {
  if (!valor) return "";
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? "" : diaMes(d);
};

/** Prazo de retirada da etiqueta PRONTA: 90 dias da conclusão (ou de hoje). */
const DIAS_PARA_RETIRAR = 90;
const retirarAte = (closedAt) => {
  const base = closedAt ? new Date(closedAt) : new Date();
  const d = Number.isNaN(base.getTime()) ? new Date() : base;
  d.setDate(d.getDate() + DIAS_PARA_RETIRAR);
  return diaMes(d);
};

const corta = (texto, n) =>
  texto && texto.length > n ? `${texto.slice(0, n)}…` : texto || "";

// 0,375 mm = 3 pontos de uma térmica de 203 dpi: barra fina que o leitor lê
// e a cabeça de impressão reproduz sem borrar.
const MODULO_MM = 0.375;

/**
 * Code 128 em SVG. A largura sai em milímetros (módulos × 0,375); se o número
 * for longo demais para a etiqueta, encolhe até caber em `larguraMaxMm` — a
 * zona de silêncio vem dentro do próprio desenho.
 */
const CodigoDeBarras = ({ valor, larguraMaxMm, alturaMm }) => {
  const desenho = barrasCode128(valor);
  if (!desenho) return null;
  const larguraMm = Math.min(desenho.largura * MODULO_MM, larguraMaxMm);
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={`${larguraMm}mm`}
      height={`${alturaMm}mm`}
      viewBox={`0 0 ${desenho.largura} 10`}
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      style={{ display: "block", margin: "0 auto" }}
    >
      {desenho.barras.map(({ x, w }) => (
        <rect key={x} x={x} y={0} width={w} height={10} fill="#000" />
      ))}
    </svg>
  );
};

const umaLinha = {
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

/**
 * Etiqueta de 40 x 25 mm com código de barras (2026-11-30, Rapha Tech).
 *
 * ENTRADA vai no equipamento quando ele chega; PRONTA, quando o serviço
 * termina, com o prazo de retirada. O código de barras guarda só os dígitos do
 * número ("1079"), que é o que o leitor digita no campo "Bipar" da página de
 * O.S. — o texto mostra o número com zeros ("OS 001079") para ler de longe.
 */
const EtiquetaComBarras = ({ order, nomeDaLoja, variante }) => {
  const aparelho = [order.equipmentType, order.brand, order.model]
    .filter(Boolean)
    .join(" ");
  const entrada = formatarDiaMes(order.openedAt || order.createdAt);
  const detalhe =
    variante === "pronta"
      ? `Retirar até ${retirarAte(order.closedAt)}`
      : [aparelho, entrada].filter(Boolean).join(" · ");

  return (
    <div
      style={{
        width: "40mm",
        // Um fio abaixo de 25 mm: com a altura exata, arredondamento do
        // navegador às vezes empurra uma segunda etiqueta em branco.
        height: "24.8mm",
        padding: "1mm 1.5mm",
        boxSizing: "border-box",
        overflow: "hidden",
        fontFamily: "Arial, Helvetica, sans-serif",
        color: "#000",
        background: "#fff",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          fontSize: "6.5pt",
          fontWeight: 700,
          lineHeight: 1.1,
        }}
      >
        <span style={{ ...umaLinha, flex: 1, minWidth: 0, textTransform: "uppercase" }}>
          {nomeDaLoja || ""}
        </span>
        {/* Borda, não fundo preto: o navegador não imprime cor de fundo por padrão. */}
        <span
          style={{
            marginLeft: "1mm",
            padding: "0 0.8mm",
            border: "0.25mm solid #000",
            letterSpacing: "0.3pt",
          }}
        >
          {variante === "pronta" ? "PRONTA" : "ENTRADA"}
        </span>
      </div>

      <div style={{ marginTop: "0.6mm" }}>
        <CodigoDeBarras valor={String(order.number || "")} larguraMaxMm={37} alturaMm={8} />
      </div>

      <div
        style={{
          fontFamily: "'Courier New', Courier, monospace",
          fontSize: "12pt",
          fontWeight: 800,
          textAlign: "center",
          lineHeight: 1.05,
          letterSpacing: "0.5pt",
        }}
      >
        OS {String(order.number || 0).padStart(6, "0")}
      </div>

      <div style={{ ...umaLinha, fontSize: "7pt", fontWeight: 700, lineHeight: 1.15 }}>
        {order.customerName || order.contact?.name || "Sem nome"}
      </div>
      <div style={{ ...umaLinha, fontSize: "6pt", lineHeight: 1.15 }}>{detalhe}</div>
    </div>
  );
};

/**
 * Etiqueta da O.S. para colar no aparelho (2026-11-19; formato 40 x 25 mm com
 * código de barras em 2026-11-30).
 *
 * Dois formatos: o de 58 mm com o QR do link público de acompanhamento
 * (`/os/<token>`) e o de 40 x 25 mm com código de barras do número, nas
 * variantes ENTRADA e PRONTA. Imprime numa janela nova (padrão do
 * `RouletteQrModal`) para sair só a etiqueta; o navegador escolhe a impressora.
 */
const ServiceOrderLabelModal = ({ order, nomeDaLoja, onClose }) => {
  const classes = useStyles();
  const etiquetaRef = useRef(null);
  const [formato, setFormato] = useState(lerFormato);
  const [variante, setVariante] = useState("entrada");

  // O serviço pronto pede a etiqueta de retirada; o resto, a de entrada.
  useEffect(() => {
    if (order) setVariante(order.status === "concluido" ? "pronta" : "entrada");
  }, [order]);

  const trocarFormato = (valor) => {
    setFormato(valor);
    gravarFormato(valor);
  };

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

    const estilo =
      formato === "barras40x25"
        ? `@page { size: 40mm 25mm; margin: 0; }
           * { box-sizing: border-box; }
           html, body { margin: 0; padding: 0; width: 40mm; height: 25mm; overflow: hidden; }
           body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }`
        : `@page { size: 58mm auto; margin: 2mm; }
           * { box-sizing: border-box; }
           body { margin: 0; font-family: sans-serif; color: #000; }
           .wrap { width: 54mm; padding: 2mm; }`;

    janela.document.write(
      `<html><head><title>Etiqueta O.S.</title>
         <style>${estilo}</style>
       </head>
       <body><div class="wrap">${conteudo}</div></body></html>`
    );
    janela.document.close();
    // `onload` porque o SVG (QR ou barras) precisa estar desenhado antes de
    // imprimir — chamar direto sai em branco em alguns navegadores.
    janela.onload = () => {
      janela.focus();
      janela.print();
    };
  }, [formato]);

  if (!order) return null;

  return (
    <Dialog open={!!order} onClose={onClose} maxWidth="xs">
      <DialogTitle>Etiqueta da O.S.</DialogTitle>

      <DialogContent dividers>
        <div className={classes.opcoes}>
          <TextField
            select
            size="small"
            variant="outlined"
            label="Formato"
            value={formato}
            onChange={(e) => trocarFormato(e.target.value)}
            style={{ minWidth: 240, flex: 1 }}
          >
            <MenuItem value="qr58">Etiqueta 58 mm (QR do acompanhamento)</MenuItem>
            <MenuItem value="barras40x25">Etiqueta 40 x 25 mm (código de barras)</MenuItem>
          </TextField>
          {formato === "barras40x25" && (
            <TextField
              select
              size="small"
              variant="outlined"
              label="Etiqueta"
              value={variante}
              onChange={(e) => setVariante(e.target.value)}
              style={{ minWidth: 140 }}
            >
              <MenuItem value="entrada">Entrada</MenuItem>
              <MenuItem value="pronta">Pronta (retirada)</MenuItem>
            </TextField>
          )}
        </div>

        {formato === "barras40x25" ? (
          <div className={classes.previaPequena}>
            <div ref={etiquetaRef} className={classes.ampliada}>
              <EtiquetaComBarras
                order={order}
                nomeDaLoja={nomeDaLoja}
                variante={variante}
              />
            </div>
          </div>
        ) : (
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
        )}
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
