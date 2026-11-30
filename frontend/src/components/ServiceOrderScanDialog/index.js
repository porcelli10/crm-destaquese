import React, { useEffect, useState } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import Chip from "@material-ui/core/Chip";
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";
import PrintOutlinedIcon from "@material-ui/icons/PrintOutlined";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import ServiceOrderEntregaDialog from "../ServiceOrderEntregaDialog";
import toastError from "../../errors/toastError";
import {
  statusLabel,
  statusColor,
  formatOrderNumber,
} from "../../helpers/serviceOrders";

const useStyles = makeStyles((theme) => ({
  cabecalho: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
    flexWrap: "wrap",
  },
  linha: {
    marginBottom: theme.spacing(0.75),
    fontSize: 14,
  },
  rotulo: {
    color: theme.palette.text.secondary,
    fontSize: 12,
    display: "block",
  },
  fotos: {
    display: "flex",
    gap: theme.spacing(1),
    flexWrap: "wrap",
    marginTop: theme.spacing(0.5),
  },
  foto: {
    width: 72,
    height: 72,
    objectFit: "cover",
    borderRadius: 4,
    border: "1px solid #ddd",
  },
  alerta: {
    marginTop: theme.spacing(2),
    padding: theme.spacing(1.5),
    borderRadius: 6,
    fontSize: 14,
    fontWeight: 600,
  },
  alertaAviso: {
    background: "#FFF4E5",
    color: "#8A4B00",
    border: "1px solid #F5C27A",
  },
  alertaOk: {
    background: "#E7F6EC",
    color: "#1B6B3A",
    border: "1px solid #9FD9B3",
  },
  alertaNeutro: {
    background: "#F3F4F6",
    color: "#4B5563",
    border: "1px solid #E5E7EB",
  },
}));

// As fotos da entrada são nomes de arquivo em `public/` — igual ao modal da O.S.
const lerFotos = (bruto) => {
  try {
    const lista = typeof bruto === "string" ? JSON.parse(bruto) : bruto;
    return Array.isArray(lista) ? lista.filter((f) => typeof f === "string") : [];
  } catch {
    return [];
  }
};

const urlDaFoto = (nome) =>
  `${process.env.REACT_APP_BACKEND_URL}/public/${encodeURIComponent(nome)}`;

// A previsão é um DIA (input date, gravado como meia-noite UTC): lê a parte de
// data em vez de converter para o fuso do navegador, que voltaria um dia.
const prazoDiaMes = (valor) => {
  if (!valor) return "";
  const [a, m, d] = String(valor).slice(0, 10).split("-");
  return a && m && d ? `${d}/${m}` : "";
};

const Linha = ({ rotulo, children }) => {
  const classes = useStyles();
  if (!children) return null;
  return (
    <div className={classes.linha}>
      <span className={classes.rotulo}>{rotulo}</span>
      {children}
    </div>
  );
};

/**
 * O que aparece quando o leitor bipa uma etiqueta (2026-11-30, Rapha Tech).
 *
 * O balcão bipa o equipamento e quer saber, sem abrir a O.S.: de quem é, o que
 * é, em que pé está — e, na hora de entregar, se o mesmo cliente ainda tem
 * outro equipamento em serviço (o "já levou tudo?" que hoje depende de memória).
 * Essa conferência usa a mesma régua de "em andamento" do painel do
 * atendimento (`emAndamento` no backend).
 */
const ServiceOrderScanDialog = ({ order, onClose, onOpenOrder, onPrintLabel }) => {
  const classes = useStyles();
  const [outras, setOutras] = useState(null);
  // Entrega pelo balcão: bipou a O.S. pronta → "Registrar entrega".
  const [entregando, setEntregando] = useState(null);
  const [entregue, setEntregue] = useState(false);

  useEffect(() => {
    setEntregue(false);
    setOutras(null);
    if (!order?.contactId) return undefined;

    let vivo = true;
    api
      .get("/service-orders", {
        params: { contactId: order.contactId, emAndamento: true },
      })
      .then(({ data }) => {
        if (!vivo) return;
        setOutras((data.serviceOrders || []).filter((o) => o.id !== order.id));
      })
      .catch((err) => {
        if (vivo) setOutras([]);
        toastError(err);
      });
    return () => {
      vivo = false;
    };
  }, [order]);

  if (!order) return null;

  const fotos = lerFotos(order.entryPhotos);
  const equipamento = [order.equipmentType, order.brand, order.model]
    .filter(Boolean)
    .join(" ");

  let alerta = null;
  if (!order.contactId) {
    alerta = (
      <div className={`${classes.alerta} ${classes.alertaNeutro}`}>
        O.S. sem contato vinculado: não dá para conferir outros equipamentos
        deste cliente.
      </div>
    );
  } else if (outras === null) {
    alerta = (
      <div className={`${classes.alerta} ${classes.alertaNeutro}`}>
        <CircularProgress size={14} style={{ marginRight: 8 }} />
        Conferindo outros equipamentos do cliente…
      </div>
    );
  } else if (outras.length > 0) {
    alerta = (
      <div className={`${classes.alerta} ${classes.alertaAviso}`}>
        ⚠️ Este cliente tem outro equipamento em serviço:{" "}
        {outras
          .map(
            (o) =>
              `O.S. ${formatOrderNumber(o.number)} (${statusLabel(o.status)}${
                o.model || o.brand ? ` · ${[o.brand, o.model].filter(Boolean).join(" ")}` : ""
              })`
          )
          .join(", ")}
      </div>
    );
  } else {
    alerta = (
      <div className={`${classes.alerta} ${classes.alertaOk}`}>
        ✅ Tudo pronto: nenhum outro equipamento deste cliente em serviço.
      </div>
    );
  }

  return (
    <Dialog open={!!order} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle disableTypography>
        <div className={classes.cabecalho}>
          <Typography variant="h6" component="span">
            O.S. {formatOrderNumber(order.number)}
          </Typography>
          <Chip
            size="small"
            label={statusLabel(order.status)}
            style={{ backgroundColor: statusColor(order.status), color: "#fff" }}
          />
        </div>
      </DialogTitle>

      <DialogContent dividers>
        <Linha rotulo="Cliente">
          {order.customerName || order.contact?.name || "Sem nome"}
        </Linha>
        <Linha rotulo="Equipamento">
          {[equipamento, order.serialNumber && `série ${order.serialNumber}`]
            .filter(Boolean)
            .join(" · ") || null}
        </Linha>
        <Linha rotulo="Acessórios">{order.accessories || null}</Linha>
        <Linha rotulo="Técnico">{order.technician?.name || null}</Linha>
        <Linha rotulo="Prazo">{prazoDiaMes(order.deliveryForecast) || null}</Linha>

        {fotos.length > 0 && (
          <div className={classes.linha}>
            <span className={classes.rotulo}>Fotos da entrada</span>
            <div className={classes.fotos}>
              {fotos.map((nome) => (
                <a key={nome} href={urlDaFoto(nome)} target="_blank" rel="noopener noreferrer">
                  <img src={urlDaFoto(nome)} alt="Foto da entrada" className={classes.foto} />
                </a>
              ))}
            </div>
          </div>
        )}

        {alerta}
      </DialogContent>

      <DialogActions>
        <Button onClick={onClose}>Fechar</Button>
        {["concluido", "garantia", "reprovado", "sem_reparo"].includes(order.status) && !order.retiradoEm && !entregue && (
          <Button color="primary" variant="outlined" onClick={() => setEntregando(order)}>
            Registrar entrega
          </Button>
        )}
        <Button
          startIcon={<PrintOutlinedIcon />}
          onClick={() => onPrintLabel(order)}
          color="primary"
        >
          Imprimir etiqueta
        </Button>
        <Button
          onClick={() => onOpenOrder(order)}
          color="primary"
          variant="contained"
        >
          Abrir O.S.
        </Button>
      </DialogActions>
      <ServiceOrderEntregaDialog
        order={entregando}
        onClose={() => setEntregando(null)}
        onEntregue={() => setEntregue(true)}
      />
    </Dialog>
  );
};

export default ServiceOrderScanDialog;
