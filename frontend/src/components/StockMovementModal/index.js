import React, { useEffect, useState } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import MenuItem from "@material-ui/core/MenuItem";
import Grid from "@material-ui/core/Grid";
import Typography from "@material-ui/core/Typography";
import Table from "@material-ui/core/Table";
import TableHead from "@material-ui/core/TableHead";
import TableBody from "@material-ui/core/TableBody";
import TableRow from "@material-ui/core/TableRow";
import TableCell from "@material-ui/core/TableCell";
import InputAdornment from "@material-ui/core/InputAdornment";
import { makeStyles } from "@material-ui/core/styles";

import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import {
  MOVEMENT_TYPES,
  movementLabel,
  formatMoney,
  formatQuantity,
  toNumber,
} from "../../helpers/products";

const useStyles = makeStyles((theme) => ({
  saldo: {
    fontSize: "0.8125rem",
    color: theme.palette.text.secondary,
    marginBottom: theme.spacing(1),
  },
  saldoNumero: {
    fontWeight: 700,
    color: theme.palette.text.primary,
  },
  secao: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.palette.primary.main,
    borderBottom: `1px solid ${theme.palette.primary.main}`,
    paddingBottom: 4,
    marginTop: theme.spacing(2),
    marginBottom: theme.spacing(1),
  },
  dica: {
    fontSize: "0.6875rem",
    color: theme.palette.text.secondary,
  },
  vazio: {
    fontSize: "0.75rem",
    color: theme.palette.tintaFraca,
    padding: theme.spacing(1.5, 0),
    textAlign: "center",
  },
  entrada: { color: "#16A34A", fontWeight: 600 },
  saida: { color: "#DC2626", fontWeight: 600 },
}));

/**
 * Movimenta o saldo e mostra o extrato do produto.
 *
 * Os três tipos não são variações do mesmo campo:
 *
 * - entrada / saída — a quantidade é o QUANTO entrou ou saiu.
 * - ajuste          — a quantidade é o saldo QUE PASSA A VALER (contagem
 *                     física). O extrato guarda a diferença.
 *
 * Confundir os dois é a forma mais fácil de estragar um inventário, então o
 * rótulo do campo muda junto do tipo.
 */
const StockMovementModal = ({ open, onClose, product, onMoved }) => {
  const classes = useStyles();

  const [type, setType] = useState("entrada");
  const [quantity, setQuantity] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [reason, setReason] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [extrato, setExtrato] = useState([]);

  const carregarExtrato = async () => {
    if (!product) return;
    try {
      const { data } = await api.get("/products/movements", {
        params: { productId: product.id },
      });
      setExtrato(data.movements || []);
    } catch (err) {
      toastError(err);
    }
  };

  useEffect(() => {
    if (!open || !product) return;
    setType("entrada");
    setQuantity("");
    setUnitCost("");
    setReason("");
    carregarExtrato();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, product]);

  const registrar = async () => {
    const qtd = toNumber(quantity);

    if (quantity === "" || qtd < 0) {
      toast.warn("Informe uma quantidade válida.");
      return;
    }

    setSalvando(true);
    try {
      await api.post(`/products/${product.id}/movements`, {
        type,
        quantity: qtd,
        unitCost: unitCost === "" ? null : toNumber(unitCost),
        reason: reason || null,
      });

      toast.success("Movimento registrado.");
      setQuantity("");
      setUnitCost("");
      setReason("");
      await carregarExtrato();
      if (onMoved) await onMoved();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  if (!product) return null;

  const ehAjuste = type === "ajuste";

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Estoque · {product.name}</DialogTitle>
      <DialogContent dividers>
        <Typography className={classes.saldo}>
          Saldo atual:{" "}
          <span className={classes.saldoNumero}>
            {formatQuantity(product.stock)} {product.unit}
          </span>
        </Typography>

        <Grid container spacing={1}>
          <Grid item xs={12} sm={4}>
            <TextField
              select
              label="Movimento"
              value={type}
              onChange={(e) => setType(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
            >
              {MOVEMENT_TYPES.map((t) => (
                <MenuItem key={t.value} value={t.value}>
                  {t.label}
                </MenuItem>
              ))}
            </TextField>
          </Grid>

          <Grid item xs={12} sm={4}>
            <TextField
              label={ehAjuste ? "Contagem física" : "Quantidade"}
              type="number"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
              helperText={
                ehAjuste ? "O saldo passa a ser este número" : `em ${product.unit}`
              }
            />
          </Grid>

          <Grid item xs={12} sm={4}>
            <TextField
              label="Custo unitário"
              type="number"
              value={unitCost}
              onChange={(e) => setUnitCost(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
              disabled={type !== "entrada"}
              InputProps={{
                startAdornment: <InputAdornment position="start">R$</InputAdornment>,
              }}
            />
          </Grid>

          <Grid item xs={12}>
            <TextField
              label="Motivo"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
              placeholder={
                ehAjuste ? "inventário" : "compra, perda, devolução..."
              }
            />
          </Grid>
        </Grid>

        <Typography className={classes.secao}>Últimos movimentos</Typography>

        {!extrato.length && (
          <div className={classes.vazio}>
            Nenhum movimento ainda. O saldo muda por aqui, e cada mudança fica
            registrada.
          </div>
        )}

        {!!extrato.length && (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Quando</TableCell>
                <TableCell>Movimento</TableCell>
                <TableCell align="right">Qtd.</TableCell>
                <TableCell align="right">Saldo</TableCell>
                <TableCell>Motivo</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {extrato.map((m) => (
                <TableRow key={m.id}>
                  <TableCell>
                    {new Date(m.createdAt).toLocaleString("pt-BR", {
                      day: "2-digit",
                      month: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </TableCell>
                  <TableCell
                    className={
                      m.type === "entrada"
                        ? classes.entrada
                        : m.type === "saida"
                        ? classes.saida
                        : undefined
                    }
                  >
                    {movementLabel(m.type)}
                  </TableCell>
                  <TableCell align="right">{formatQuantity(m.quantity)}</TableCell>
                  <TableCell align="right">
                    {formatQuantity(m.balanceAfter)}
                  </TableCell>
                  <TableCell>
                    {m.reason || "—"}
                    {m.unitCost ? ` · ${formatMoney(m.unitCost)}` : ""}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="secondary" disabled={salvando}>
          Fechar
        </Button>
        <Button
          onClick={registrar}
          color="primary"
          variant="contained"
          disabled={salvando}
        >
          Registrar
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default StockMovementModal;
