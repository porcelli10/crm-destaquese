import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  TextField,
  Tooltip,
  Typography,
} from "@material-ui/core";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import EditIcon from "@material-ui/icons/Edit";
import ArrowUpwardIcon from "@material-ui/icons/ArrowUpward";
import ArrowDownwardIcon from "@material-ui/icons/ArrowDownward";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import {
  SERVICE_ORDER_STATUSES,
  statusLabel,
  fetchSituacoes,
} from "../../helpers/serviceOrders";

/*
 * Situações de O.S. da empresa (2026-12-03). Cada uma equivale a uma etapa
 * fixa: a O.S. que entra nela fica naquela etapa, e é a etapa que manda no
 * aviso ao cliente, no Caixa, na venda, na comissão e nos lembretes. Por isso
 * a etapa de uma situação que já tem O.S. não muda (o servidor recusa).
 */

const CORES = ["#6B7280", "#F59E0B", "#3B82F6", "#10B981", "#EF4444", "#F97316", "#682EE3", "#0EA5E9", "#EC4899", "#14B8A6"];

const VAZIA = { id: null, name: "", baseStatus: "aprovado", color: "#3B82F6" };

const ServiceOrderSituationsModal = ({ open, onClose }) => {
  const [lista, setLista] = useState([]);
  const [form, setForm] = useState(VAZIA);
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    try {
      setLista(await fetchSituacoes());
    } catch (err) {
      toastError(err);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setForm(VAZIA);
      carregar();
    }
  }, [open, carregar]);

  const salvar = async () => {
    if (!form.name.trim()) {
      toast.error("Dê um nome para a situação.");
      return;
    }
    setSalvando(true);
    try {
      const corpo = { name: form.name, baseStatus: form.baseStatus, color: form.color };
      if (form.id) {
        await api.put(`/service-order-situations/${form.id}`, corpo);
        toast.success("Situação atualizada.");
      } else {
        await api.post("/service-order-situations", corpo);
        toast.success("Situação criada.");
      }
      setForm(VAZIA);
      await carregar();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const apagar = async (s) => {
    if (
      !window.confirm(
        `Apagar a situação "${s.name}"? As O.S. que estão nela voltam para "${statusLabel(
          s.baseStatus
        )}". Nada é perdido.`
      )
    )
      return;
    try {
      const { data } = await api.delete(`/service-order-situations/${s.id}`);
      toast.success(
        data?.devolvidas
          ? `Situação apagada. ${data.devolvidas} O.S. voltaram para "${statusLabel(s.baseStatus)}".`
          : "Situação apagada."
      );
      if (form.id === s.id) setForm(VAZIA);
      await carregar();
    } catch (err) {
      toastError(err);
    }
  };

  // Ordem dentro da mesma etapa: troca a posição com a vizinha.
  const mover = async (s, direcao) => {
    const irmas = lista.filter((x) => x.baseStatus === s.baseStatus);
    const i = irmas.findIndex((x) => x.id === s.id);
    const outra = irmas[i + direcao];
    if (!outra) return;
    try {
      await api.put(`/service-order-situations/${s.id}`, { position: outra.position });
      await api.put(`/service-order-situations/${outra.id}`, { position: s.position });
      await carregar();
    } catch (err) {
      toastError(err);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth scroll="paper">
      <DialogTitle>Situações da O.S.</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" color="textSecondary" style={{ marginBottom: 12 }}>
          Crie situações próprias, como "Aguardando peça" ou "Na bancada". Cada uma equivale a uma
          etapa fixa e aparece no quadro logo depois dela. É a etapa que decide o aviso ao cliente,
          o Caixa e os lembretes: mudar entre situações da mesma etapa não manda nada ao cliente.
        </Typography>

        {SERVICE_ORDER_STATUSES.map((status) => {
          const daEtapa = lista.filter((s) => s.baseStatus === status);
          if (!daEtapa.length) return null;
          return (
            <div key={status} style={{ marginBottom: 12 }}>
              <Typography variant="caption" color="textSecondary" style={{ fontWeight: 700 }}>
                Equivalem a {statusLabel(status)}
              </Typography>
              {daEtapa.map((s, i) => (
                <div
                  key={s.id}
                  style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0" }}
                >
                  <span
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: "50%",
                      backgroundColor: s.color,
                      flexShrink: 0,
                    }}
                  />
                  <Typography variant="body2" style={{ flex: 1 }}>
                    {s.name}
                  </Typography>
                  <Tooltip title="Subir">
                    <span>
                      <IconButton size="small" aria-label="Subir" disabled={i === 0} onClick={() => mover(s, -1)}>
                        <ArrowUpwardIcon fontSize="small" />
                      </IconButton>
                    </span>
                  </Tooltip>
                  <Tooltip title="Descer">
                    <span>
                      <IconButton
                        size="small"
                        aria-label="Descer"
                        disabled={i === daEtapa.length - 1}
                        onClick={() => mover(s, 1)}
                      >
                        <ArrowDownwardIcon fontSize="small" />
                      </IconButton>
                    </span>
                  </Tooltip>
                  <Tooltip title="Editar">
                    <IconButton
                      size="small"
                      aria-label="Editar"
                      onClick={() =>
                        setForm({ id: s.id, name: s.name, baseStatus: s.baseStatus, color: s.color })
                      }
                    >
                      <EditIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title="Apagar">
                    <IconButton size="small" aria-label="Apagar" onClick={() => apagar(s)}>
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                </div>
              ))}
            </div>
          );
        })}
        {!lista.length && (
          <Typography variant="body2" color="textSecondary" style={{ marginBottom: 12 }}>
            Nenhuma situação criada ainda. Use o formulário abaixo para criar a primeira.
          </Typography>
        )}

        <Typography variant="subtitle2" style={{ marginTop: 8 }}>
          {form.id ? "Editar situação" : "Nova situação"}
        </Typography>
        <TextField
          label="Nome"
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
          variant="outlined"
          margin="dense"
          fullWidth
          inputProps={{ maxLength: 60 }}
        />
        <TextField
          label="Equivale à etapa"
          select
          value={form.baseStatus}
          onChange={(e) => setForm((f) => ({ ...f, baseStatus: e.target.value }))}
          variant="outlined"
          margin="dense"
          fullWidth
          helperText={
            form.id ? "Não dá para trocar a etapa de uma situação que já tem O.S." : undefined
          }
        >
          {SERVICE_ORDER_STATUSES.map((status) => (
            <MenuItem key={status} value={status}>
              {statusLabel(status)}
            </MenuItem>
          ))}
        </TextField>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
          {CORES.map((cor) => (
            <button
              key={cor}
              type="button"
              aria-label={`Cor ${cor}`}
              onClick={() => setForm((f) => ({ ...f, color: cor }))}
              style={{
                width: 24,
                height: 24,
                borderRadius: "50%",
                backgroundColor: cor,
                border: form.color === cor ? "3px solid #1A1A1A" : "2px solid transparent",
                cursor: "pointer",
              }}
            />
          ))}
        </div>
      </DialogContent>
      <DialogActions>
        {form.id && <Button onClick={() => setForm(VAZIA)}>Cancelar edição</Button>}
        <Button onClick={onClose}>Fechar</Button>
        <Button color="primary" variant="contained" onClick={salvar} disabled={salvando}>
          {form.id ? "Salvar" : "Criar situação"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ServiceOrderSituationsModal;
