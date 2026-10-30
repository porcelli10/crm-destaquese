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
import InputAdornment from "@material-ui/core/InputAdornment";
import { makeStyles } from "@material-ui/core/styles";

import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { PRODUCT_TYPES, PRODUCT_UNITS } from "../../helpers/products";

const useStyles = makeStyles((theme) => ({
  secao: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.palette.primary.main,
    borderBottom: `1px solid ${theme.palette.primary.main}`,
    paddingBottom: 4,
    marginTop: theme.spacing(2),
    marginBottom: theme.spacing(0.5),
  },
  dica: {
    fontSize: "0.6875rem",
    color: theme.palette.text.secondary,
    marginTop: 4,
  },
}));

const VAZIO = {
  name: "",
  sku: "",
  barcode: "",
  category: "",
  unit: "UN",
  type: "peca",
  costPrice: "",
  salePrice: "",
  minStock: "",
  initialStock: "",
  ncm: "",
  origin: "",
  notes: "",
};

/**
 * Cadastro do produto.
 *
 * A "Quantidade" só existe no CADASTRO: o servidor a lança como entrada no
 * extrato ("Saldo inicial do cadastro"). Na EDIÇÃO o saldo não se mexe aqui,
 * de propósito — muda por movimento (entrada, saída ou ajuste de contagem),
 * que registra o porquê. Um campo editável deixaria o saldo mudar sem rastro.
 */
const ProductModal = ({ open, onClose, productId, onSaved }) => {
  const classes = useStyles();

  const [produto, setProduto] = useState(VAZIO);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!open) return;

    if (!productId) {
      setProduto(VAZIO);
      return;
    }

    (async () => {
      try {
        const { data } = await api.get(`/products/${productId}`);
        setProduto({
          ...VAZIO,
          ...Object.fromEntries(
            Object.entries(data).map(([k, v]) => [k, v === null ? "" : v])
          ),
        });
      } catch (err) {
        toastError(err);
      }
    })();
  }, [open, productId]);

  const campo = (chave) => (evento) =>
    setProduto((atual) => ({ ...atual, [chave]: evento.target.value }));

  const salvar = async () => {
    if (!produto.name || produto.name.trim().length < 2) {
      toast.warn("Informe o nome do produto.");
      return;
    }

    if (!productId && Number(produto.initialStock) < 0) {
      toast.warn("A quantidade não pode ser negativa.");
      return;
    }

    setSalvando(true);
    try {
      const payload = { ...produto };
      if (productId || ehServico) delete payload.initialStock;
      if (productId) {
        await api.put(`/products/${productId}`, payload);
      } else {
        await api.post("/products", payload);
      }
      toast.success(productId ? "Produto atualizado." : "Produto cadastrado.");
      if (onSaved) await onSaved();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const ehServico = produto.type === "servico";

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>{productId ? "Editar produto" : "Novo produto"}</DialogTitle>
      <DialogContent dividers>
        <Grid container spacing={1}>
          <Grid item xs={12} sm={8}>
            <TextField
              label="Nome"
              value={produto.name}
              onChange={campo("name")}
              variant="outlined"
              margin="dense"
              fullWidth
              autoFocus
            />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField
              select
              label="Tipo"
              value={produto.type}
              onChange={campo("type")}
              variant="outlined"
              margin="dense"
              fullWidth
            >
              {PRODUCT_TYPES.map((t) => (
                <MenuItem key={t.value} value={t.value}>
                  {t.label}
                </MenuItem>
              ))}
            </TextField>
            {ehServico && (
              <Typography className={classes.dica}>
                Serviço não controla saldo.
              </Typography>
            )}
          </Grid>

          <Grid item xs={12} sm={4}>
            <TextField
              label="Código interno"
              value={produto.sku}
              onChange={campo("sku")}
              variant="outlined"
              margin="dense"
              fullWidth
            />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField
              label="Código de barras"
              value={produto.barcode}
              onChange={campo("barcode")}
              variant="outlined"
              margin="dense"
              fullWidth
            />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField
              label="Categoria"
              value={produto.category}
              onChange={campo("category")}
              variant="outlined"
              margin="dense"
              fullWidth
            />
          </Grid>

          <Grid item xs={12}>
            <Typography className={classes.secao}>Valores</Typography>
          </Grid>

          <Grid item xs={6} sm={3}>
            <TextField
              label="Custo"
              type="number"
              value={produto.costPrice}
              onChange={campo("costPrice")}
              variant="outlined"
              margin="dense"
              fullWidth
              InputProps={{
                startAdornment: <InputAdornment position="start">R$</InputAdornment>,
              }}
            />
          </Grid>
          <Grid item xs={6} sm={3}>
            <TextField
              label="Venda"
              type="number"
              value={produto.salePrice}
              onChange={campo("salePrice")}
              variant="outlined"
              margin="dense"
              fullWidth
              InputProps={{
                startAdornment: <InputAdornment position="start">R$</InputAdornment>,
              }}
            />
          </Grid>
          <Grid item xs={6} sm={3}>
            <TextField
              select
              label="Unidade"
              value={produto.unit}
              onChange={campo("unit")}
              variant="outlined"
              margin="dense"
              fullWidth
            >
              {PRODUCT_UNITS.map((u) => (
                <MenuItem key={u} value={u}>
                  {u}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid item xs={6} sm={3}>
            <TextField
              label="Estoque mínimo"
              type="number"
              value={produto.minStock}
              onChange={campo("minStock")}
              variant="outlined"
              margin="dense"
              fullWidth
              disabled={ehServico}
              helperText="0 = não avisa"
            />
          </Grid>

          {!productId && !ehServico && (
            <Grid item xs={6} sm={3}>
              <TextField
                label="Quantidade"
                type="number"
                value={produto.initialStock}
                onChange={campo("initialStock")}
                variant="outlined"
                margin="dense"
                fullWidth
                inputProps={{ min: 0 }}
                helperText="Saldo inicial"
              />
            </Grid>
          )}

          <Grid item xs={12}>
            <Typography className={classes.secao}>Fiscal (opcional)</Typography>
            <Typography className={classes.dica}>
              O sistema ainda não emite nota. Estes campos ficam guardados para
              quando emitir — preencher agora evita revisar o catálogo inteiro
              depois.
            </Typography>
          </Grid>

          <Grid item xs={6}>
            <TextField
              label="NCM"
              value={produto.ncm}
              onChange={campo("ncm")}
              variant="outlined"
              margin="dense"
              fullWidth
            />
          </Grid>
          <Grid item xs={6}>
            <TextField
              label="Origem"
              value={produto.origin}
              onChange={campo("origin")}
              variant="outlined"
              margin="dense"
              fullWidth
              helperText="0 = nacional"
            />
          </Grid>

          <Grid item xs={12}>
            <TextField
              label="Observações"
              value={produto.notes}
              onChange={campo("notes")}
              variant="outlined"
              margin="dense"
              fullWidth
              multiline
              minRows={2}
            />
          </Grid>
        </Grid>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} color="secondary" disabled={salvando}>
          Cancelar
        </Button>
        <Button
          onClick={salvar}
          color="primary"
          variant="contained"
          disabled={salvando}
        >
          Salvar
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ProductModal;
