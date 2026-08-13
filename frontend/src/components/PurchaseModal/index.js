import React, { useEffect, useState } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import MenuItem from "@material-ui/core/MenuItem";
import Grid from "@material-ui/core/Grid";
import IconButton from "@material-ui/core/IconButton";
import Typography from "@material-ui/core/Typography";
import InputAdornment from "@material-ui/core/InputAdornment";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import AddIcon from "@material-ui/icons/Add";
import { makeStyles } from "@material-ui/core/styles";

import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import ProductPicker from "../ProductPicker";
import { formatMoney, toNumber } from "../../helpers/products";

const useStyles = makeStyles((theme) => ({
  linha: {
    display: "flex",
    gap: theme.spacing(1),
    alignItems: "flex-start",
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
  totais: {
    marginTop: theme.spacing(1),
    textAlign: "right",
    fontVariantNumeric: "tabular-nums",
  },
  aviso: {
    fontSize: "0.6875rem",
    color: theme.palette.text.secondary,
    marginTop: theme.spacing(0.5),
  },
}));

const ITEM_VAZIO = { productId: null, description: "", quantity: 1, unitCost: 0 };

/**
 * Compra: a entrada de mercadoria.
 *
 * O item aqui EXIGE produto do catálogo, ao contrário do orçamento da O.S.:
 * comprar é dar entrada em estoque, e não existe entrada de coisa que não está
 * cadastrada. O `ProductPicker` é o mesmo, mas quem não escolher do catálogo
 * fica sem o vínculo e a linha é descartada ao salvar.
 */
const PurchaseModal = ({ open, onClose, purchaseId, onSaved }) => {
  const classes = useStyles();

  const [supplierId, setSupplierId] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [freight, setFreight] = useState("");
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState("rascunho");
  const [items, setItems] = useState([{ ...ITEM_VAZIO }]);
  const [fornecedores, setFornecedores] = useState([]);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!open) return;

    api
      .get("/purchases/suppliers")
      .then(({ data }) => setFornecedores(data || []))
      .catch(() => setFornecedores([]));

    if (!purchaseId) {
      setSupplierId("");
      setInvoiceNumber("");
      setFreight("");
      setNotes("");
      setStatus("rascunho");
      setItems([{ ...ITEM_VAZIO }]);
      return;
    }

    (async () => {
      try {
        const { data } = await api.get(`/purchases/${purchaseId}`);
        setSupplierId(data.supplierId || "");
        setInvoiceNumber(data.invoiceNumber || "");
        setFreight(data.freight || "");
        setNotes(data.notes || "");
        setStatus(data.status);
        setItems(
          (data.items || []).map((item) => ({
            productId: item.productId,
            description: item.product?.name || "",
            quantity: toNumber(item.quantity),
            unitCost: toNumber(item.unitCost),
          }))
        );
      } catch (err) {
        toastError(err);
      }
    })();
  }, [open, purchaseId]);

  const mudarItem = (indice, chave, valor) =>
    setItems((atual) =>
      atual.map((item, i) => (i === indice ? { ...item, [chave]: valor } : item))
    );

  const escolherProduto = (indice, produto) =>
    setItems((atual) =>
      atual.map((item, i) =>
        i === indice
          ? {
              ...item,
              productId: produto.id,
              description: produto.name,
              // O custo sugerido é o do cadastro; a nota manda, e o campo
              // continua editável.
              unitCost: toNumber(produto.costPrice) || item.unitCost,
            }
          : item
      )
    );

  const subtotal = items.reduce(
    (soma, item) => soma + toNumber(item.quantity) * toNumber(item.unitCost),
    0
  );
  const total = subtotal + toNumber(freight);

  const recebida = status === "recebida";

  const salvar = async () => {
    const validos = items.filter((item) => item.productId);

    if (!validos.length) {
      toast.warn("Escolha ao menos um produto do catálogo.");
      return;
    }

    setSalvando(true);
    try {
      const payload = {
        supplierId: supplierId || null,
        invoiceNumber,
        freight: toNumber(freight),
        notes,
        items: validos.map((item) => ({
          productId: item.productId,
          quantity: toNumber(item.quantity) || 1,
          unitCost: toNumber(item.unitCost),
        })),
      };

      if (purchaseId) {
        await api.put(`/purchases/${purchaseId}`, payload);
      } else {
        await api.post("/purchases", payload);
      }

      toast.success("Compra salva.");
      if (onSaved) await onSaved();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>
        {purchaseId ? `Compra #${purchaseId}` : "Nova compra"}
        {recebida && " · recebida"}
      </DialogTitle>
      <DialogContent dividers>
        {recebida && (
          <Typography className={classes.aviso}>
            Esta compra já deu entrada no estoque e não pode mais ser editada.
            Corrigir aqui deixaria o saldo diferente do que entrou.
          </Typography>
        )}

        <Grid container spacing={1}>
          <Grid item xs={12} sm={5}>
            <TextField
              select
              label="Fornecedor"
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
              disabled={recebida}
            >
              <MenuItem value="">—</MenuItem>
              {fornecedores.map((f) => (
                <MenuItem key={f.id} value={f.id}>
                  {f.name}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField
              label="Nota do fornecedor"
              value={invoiceNumber}
              onChange={(e) => setInvoiceNumber(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
              disabled={recebida}
            />
          </Grid>
          <Grid item xs={12} sm={3}>
            <TextField
              label="Frete"
              type="number"
              value={freight}
              onChange={(e) => setFreight(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
              disabled={recebida}
              InputProps={{
                startAdornment: <InputAdornment position="start">R$</InputAdornment>,
              }}
              helperText="rateado por valor"
            />
          </Grid>
        </Grid>

        <Typography className={classes.secao}>Itens</Typography>

        {items.map((item, indice) => (
          // eslint-disable-next-line react/no-array-index-key
          <div className={classes.linha} key={indice}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <ProductPicker
                value={item.productId}
                description={item.description}
                disabled={recebida}
                onType={(texto) => {
                  mudarItem(indice, "description", texto);
                  if (item.productId) mudarItem(indice, "productId", null);
                }}
                onPick={(produto) => escolherProduto(indice, produto)}
              />
            </div>
            <TextField
              label="Qtd"
              type="number"
              value={item.quantity}
              onChange={(e) => mudarItem(indice, "quantity", e.target.value)}
              variant="outlined"
              margin="dense"
              style={{ width: 90 }}
              disabled={recebida}
            />
            <TextField
              label="Custo un."
              type="number"
              value={item.unitCost}
              onChange={(e) => mudarItem(indice, "unitCost", e.target.value)}
              variant="outlined"
              margin="dense"
              style={{ width: 120 }}
              disabled={recebida}
            />
            <IconButton
              size="small"
              style={{ marginTop: 12 }}
              aria-label="Remover item"
              disabled={recebida}
              onClick={() =>
                setItems((atual) => atual.filter((_, i) => i !== indice))
              }
            >
              <DeleteOutlineIcon fontSize="small" />
            </IconButton>
          </div>
        ))}

        {!recebida && (
          <Button
            size="small"
            startIcon={<AddIcon />}
            onClick={() => setItems((atual) => [...atual, { ...ITEM_VAZIO }])}
          >
            Adicionar item
          </Button>
        )}

        <div className={classes.totais}>
          <Typography variant="body2">
            Itens: {formatMoney(subtotal)} · Frete: {formatMoney(freight)}
          </Typography>
          <Typography variant="subtitle1" style={{ fontWeight: 700 }}>
            Total: {formatMoney(total)}
          </Typography>
        </div>

        <TextField
          label="Observações"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          variant="outlined"
          margin="dense"
          fullWidth
          multiline
          minRows={2}
          disabled={recebida}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="secondary" disabled={salvando}>
          Fechar
        </Button>
        {!recebida && (
          <Button
            onClick={salvar}
            color="primary"
            variant="contained"
            disabled={salvando}
          >
            Salvar rascunho
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
};

export default PurchaseModal;
