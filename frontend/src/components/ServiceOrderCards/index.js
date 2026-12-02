import React, { useState } from "react";
import { makeStyles } from "@material-ui/core/styles";
import ButtonBase from "@material-ui/core/ButtonBase";
import Chip from "@material-ui/core/Chip";
import IconButton from "@material-ui/core/IconButton";
import Menu from "@material-ui/core/Menu";
import MenuItem from "@material-ui/core/MenuItem";
import ListItemIcon from "@material-ui/core/ListItemIcon";
import ListItemText from "@material-ui/core/ListItemText";
import MoreVertIcon from "@material-ui/icons/MoreVert";
import EditIcon from "@material-ui/icons/Edit";
import PictureAsPdfIcon from "@material-ui/icons/PictureAsPdf";
import PrintOutlinedIcon from "@material-ui/icons/PrintOutlined";
import SendIcon from "@material-ui/icons/Send";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";

import {
  statusLabel,
  statusColor,
  formatMoney,
  formatOrderNumber,
  garantiaRestante,
} from "../../helpers/serviceOrders";

const useStyles = makeStyles((theme) => ({
  // Uma coluna no celular; duas no tablet, que tem largura para isso.
  lista: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: theme.spacing(1),
    alignItems: "start",
    [theme.breakpoints.up("sm")]: {
      gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    },
  },
  cartao: {
    position: "relative",
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 12,
    backgroundColor: theme.palette.superficie,
  },
  // A área tocável é o cartão inteiro menos o ⋮: tocar abre a O.S.
  toque: {
    display: "block",
    width: "100%",
    textAlign: "left",
    padding: theme.spacing(1.25, 1.5),
    paddingRight: 44,
    borderRadius: 12,
    font: "inherit",
    color: "inherit",
  },
  topo: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
    marginBottom: 4,
  },
  numero: {
    fontWeight: 700,
    fontSize: "0.9375rem",
    fontVariantNumeric: "tabular-nums",
    color: theme.palette.tinta,
  },
  situacao: {
    height: 22,
    fontSize: 12,
    fontWeight: 600,
    color: "#fff",
  },
  valor: {
    marginLeft: "auto",
    fontWeight: 700,
    fontSize: "0.875rem",
    fontVariantNumeric: "tabular-nums",
    color: theme.palette.tinta,
    whiteSpace: "nowrap",
  },
  cliente: {
    fontSize: "0.875rem",
    fontWeight: 600,
    color: theme.palette.tinta,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  telefone: {
    fontWeight: 400,
    color: theme.palette.tintaFraca,
    marginLeft: 6,
  },
  aparelho: {
    fontSize: "0.8125rem",
    color: theme.palette.tintaSuave,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  marcas: {
    display: "flex",
    flexWrap: "wrap",
    gap: 4,
    marginTop: 6,
  },
  marca: {
    height: 22,
    fontSize: 11,
    fontWeight: 700,
    maxWidth: "100%",
  },
  rodape: {
    display: "flex",
    flexWrap: "wrap",
    columnGap: 8,
    rowGap: 2,
    marginTop: 6,
    fontSize: 12,
    color: theme.palette.tintaFraca,
  },
  mais: {
    position: "absolute",
    top: 6,
    right: 4,
  },
}));

// As mesmas cores da tabela: fundo claro fixo com a tinta fixa junto, que lê
// igual no claro e no escuro.
const MARCAS = {
  pelicula: { background: "#D6E8FF", color: "#0B3D91" },
  urgente: { background: "#FFD6D6", color: "#9A0A0A" },
  peca: { background: "#FFE9C7", color: "#8A4B00" },
};

/**
 * A lista das O.S. no celular: um cartão por ordem no lugar da tabela.
 *
 * A tabela de oito colunas mostrava só Nº, Cliente e Equipamento numa tela de
 * 390px — situação, prazo, valor e as ações ficavam do lado de fora, e o nome
 * do cliente quebrava em três linhas. O cartão põe na primeira linha o que se
 * procura de relance (número, situação, valor), e o prazo e os marcadores
 * (urgente, aguardando peça) à vista. Tocar abre a O.S.; o ⋮ guarda o resto.
 */
const ServiceOrderCards = ({
  orders,
  prazoDaOs,
  onOpen,
  onPdf,
  onEtiqueta,
  onSend,
  onDelete,
}) => {
  const classes = useStyles();
  const [menu, setMenu] = useState(null);

  const fecharE = (acao) => () => {
    const order = menu?.order;
    setMenu(null);
    if (order && acao) acao(order);
  };

  return (
    <div className={classes.lista}>
      {orders.map((order) => {
        const prazo = prazoDaOs(order);
        const garantia = garantiaRestante(order.closedAt, order.warrantyDays);
        const aparelho = [order.equipmentType, order.brand, order.model, order.color]
          .filter(Boolean)
          .join(" · ");
        const pelicula = order.kind === "pelicula" || order.filmApplied;

        return (
          <div className={classes.cartao} key={order.id}>
            <ButtonBase
              className={classes.toque}
              onClick={() => onOpen(order.id)}
              aria-label={`Abrir O.S. ${formatOrderNumber(order.number)} de ${order.customerName || "cliente"}`}
            >
              <div className={classes.topo}>
                <span className={classes.numero}>{formatOrderNumber(order.number)}</span>
                <Chip
                  size="small"
                  label={statusLabel(order.status)}
                  className={classes.situacao}
                  style={{ backgroundColor: statusColor(order.status) }}
                />
                <span className={classes.valor}>{formatMoney(order.totalValue)}</span>
              </div>

              <div className={classes.cliente}>
                {order.customerName || "Sem nome"}
                {order.customerPhone && (
                  <span className={classes.telefone}>{order.customerPhone}</span>
                )}
              </div>
              {aparelho && <div className={classes.aparelho}>{aparelho}</div>}

              {(pelicula || order.urgent || order.needsPart) && (
                <div className={classes.marcas}>
                  {order.urgent && (
                    <Chip size="small" label="Urgente" className={classes.marca} style={MARCAS.urgente} />
                  )}
                  {order.needsPart && (
                    <Chip
                      size="small"
                      className={classes.marca}
                      style={MARCAS.peca}
                      label={
                        order.partDescription
                          ? `Aguardando peça: ${order.partDescription}`
                          : "Aguardando peça"
                      }
                    />
                  )}
                  {pelicula && (
                    <Chip
                      size="small"
                      className={classes.marca}
                      style={MARCAS.pelicula}
                      label={
                        order.kind === "pelicula"
                          ? `Película${order.filmType ? `: ${order.filmType}` : ""}`
                          : "Película aplicada"
                      }
                    />
                  )}
                </div>
              )}

              <div className={classes.rodape}>
                {prazo && (
                  <span style={{ color: prazo.cor, fontWeight: prazo.cor ? 700 : 400 }}>
                    {prazo.texto}
                  </span>
                )}
                {order.abandonadoEm && !order.retiradoEm && (
                  <span style={{ color: "#B91C1C", fontWeight: 700 }}>abandonada</span>
                )}
                {garantia && !garantia.pendente && (
                  <span style={{ color: garantia.dias < 0 ? "#B91C1C" : undefined }}>
                    {garantia.dias < 0
                      ? `garantia vencida há ${-garantia.dias}d`
                      : garantia.dias === 0
                      ? "garantia vence hoje"
                      : `garantia: ${garantia.dias}d`}
                  </span>
                )}
                {order.technician?.name && <span>Téc. {order.technician.name}</span>}
                {order.createdAt && (
                  <span>aberta {new Date(order.createdAt).toLocaleDateString("pt-BR")}</span>
                )}
              </div>
            </ButtonBase>

            <IconButton
              className={classes.mais}
              size="small"
              aria-label={`Ações da O.S. ${formatOrderNumber(order.number)}`}
              onClick={(e) => setMenu({ anchor: e.currentTarget, order })}
            >
              <MoreVertIcon fontSize="small" />
            </IconButton>
          </div>
        );
      })}

      <Menu anchorEl={menu?.anchor} open={Boolean(menu)} onClose={() => setMenu(null)}>
        <MenuItem onClick={fecharE((o) => onOpen(o.id))}>
          <ListItemIcon><EditIcon fontSize="small" /></ListItemIcon>
          <ListItemText primary="Abrir / editar" />
        </MenuItem>
        <MenuItem onClick={fecharE(onPdf)}>
          <ListItemIcon><PictureAsPdfIcon fontSize="small" /></ListItemIcon>
          <ListItemText primary="Gerar PDF" />
        </MenuItem>
        <MenuItem onClick={fecharE(onEtiqueta)}>
          <ListItemIcon><PrintOutlinedIcon fontSize="small" /></ListItemIcon>
          <ListItemText primary="Imprimir etiqueta" />
        </MenuItem>
        <MenuItem onClick={fecharE(onSend)}>
          <ListItemIcon><SendIcon fontSize="small" /></ListItemIcon>
          <ListItemText primary="Enviar ao cliente" />
        </MenuItem>
        {onDelete && (
          <MenuItem onClick={fecharE(onDelete)}>
            <ListItemIcon><DeleteOutlineIcon fontSize="small" /></ListItemIcon>
            <ListItemText primary="Excluir" />
          </MenuItem>
        )}
      </Menu>
    </div>
  );
};

export default ServiceOrderCards;
