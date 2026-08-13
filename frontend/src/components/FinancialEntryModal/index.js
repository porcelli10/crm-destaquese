import React, { useEffect, useState } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import MenuItem from "@material-ui/core/MenuItem";
import Grid from "@material-ui/core/Grid";
import InputAdornment from "@material-ui/core/InputAdornment";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import Switch from "@material-ui/core/Switch";

import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import {
  ENTRY_TYPES,
  CATEGORIAS_SUGERIDAS,
  PAYMENT_METHODS,
  hojeISO,
} from "../../helpers/finance";

const VAZIO = {
  type: "despesa",
  description: "",
  category: "",
  amount: "",
  dueDate: hojeISO(),
  paidAt: "",
  paymentMethod: "",
  notes: "",
};

const FinancialEntryModal = ({ open, onClose, entry, onSaved }) => {
  const [dados, setDados] = useState(VAZIO);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (!open) return;

    if (!entry) {
      setDados(VAZIO);
      return;
    }

    setDados({
      ...VAZIO,
      ...Object.fromEntries(
        Object.entries(entry)
          .filter(([k]) => k in VAZIO)
          .map(([k, v]) => [k, v === null ? "" : v])
      ),
    });
  }, [open, entry]);

  const campo = (chave) => (evento) =>
    setDados((atual) => ({ ...atual, [chave]: evento.target.value }));

  const salvar = async () => {
    if (!dados.description || dados.description.trim().length < 2) {
      toast.warn("Informe a descrição do lançamento.");
      return;
    }

    setSalvando(true);
    try {
      if (entry?.id) {
        await api.put(`/finance/${entry.id}`, dados);
      } else {
        await api.post("/finance", dados);
      }
      toast.success("Lançamento salvo.");
      if (onSaved) await onSaved();
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const pago = Boolean(dados.paidAt);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>
        {entry?.id ? "Editar lançamento" : "Novo lançamento"}
      </DialogTitle>
      <DialogContent dividers>
        <Grid container spacing={1}>
          <Grid item xs={12} sm={4}>
            <TextField
              select
              label="Tipo"
              value={dados.type}
              onChange={campo("type")}
              variant="outlined"
              margin="dense"
              fullWidth
              // Trocar receita por despesa depois de lançado inverteria o sinal
              // do caixa sem deixar rastro; melhor apagar e lançar de novo.
              disabled={Boolean(entry?.id)}
            >
              {ENTRY_TYPES.map((t) => (
                <MenuItem key={t.value} value={t.value}>
                  {t.label}
                </MenuItem>
              ))}
            </TextField>
          </Grid>

          <Grid item xs={12} sm={8}>
            <TextField
              label="Descrição"
              value={dados.description}
              onChange={campo("description")}
              variant="outlined"
              margin="dense"
              fullWidth
              autoFocus
            />
          </Grid>

          <Grid item xs={12} sm={4}>
            <TextField
              label="Valor"
              type="number"
              value={dados.amount}
              onChange={campo("amount")}
              variant="outlined"
              margin="dense"
              fullWidth
              InputProps={{
                startAdornment: <InputAdornment position="start">R$</InputAdornment>,
              }}
            />
          </Grid>

          <Grid item xs={12} sm={4}>
            <TextField
              select
              label="Categoria"
              value={dados.category}
              onChange={campo("category")}
              variant="outlined"
              margin="dense"
              fullWidth
            >
              <MenuItem value="">—</MenuItem>
              {(CATEGORIAS_SUGERIDAS[dados.type] || []).map((c) => (
                <MenuItem key={c} value={c}>
                  {c}
                </MenuItem>
              ))}
            </TextField>
          </Grid>

          <Grid item xs={12} sm={4}>
            <TextField
              label="Vencimento"
              type="date"
              value={dados.dueDate || ""}
              onChange={campo("dueDate")}
              variant="outlined"
              margin="dense"
              fullWidth
              InputLabelProps={{ shrink: true }}
            />
          </Grid>

          <Grid item xs={12} sm={6}>
            <FormControlLabel
              control={
                <Switch
                  checked={pago}
                  color="primary"
                  onChange={(e) =>
                    setDados((atual) => ({
                      ...atual,
                      // Marcar como pago NUNCA mexe no vencimento: a diferença
                      // entre os dois é o que mostra o atraso.
                      paidAt: e.target.checked ? hojeISO() : "",
                    }))
                  }
                />
              }
              label="Já foi pago"
            />
          </Grid>

          {pago && (
            <>
              <Grid item xs={12} sm={6}>
                <TextField
                  label="Data do pagamento"
                  type="date"
                  value={dados.paidAt || ""}
                  onChange={campo("paidAt")}
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  InputLabelProps={{ shrink: true }}
                />
              </Grid>
              <Grid item xs={12} sm={6}>
                <TextField
                  select
                  label="Forma de pagamento"
                  value={dados.paymentMethod || ""}
                  onChange={campo("paymentMethod")}
                  variant="outlined"
                  margin="dense"
                  fullWidth
                >
                  <MenuItem value="">—</MenuItem>
                  {PAYMENT_METHODS.map((m) => (
                    <MenuItem key={m} value={m}>
                      {m}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
            </>
          )}

          <Grid item xs={12}>
            <TextField
              label="Observações"
              value={dados.notes || ""}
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

export default FinancialEntryModal;
