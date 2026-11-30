import React, { useContext, useEffect, useMemo, useState } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import Checkbox from "@material-ui/core/Checkbox";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import TextField from "@material-ui/core/TextField";
import MenuItem from "@material-ui/core/MenuItem";
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";
import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";
import { formatOrderNumber } from "../../helpers/serviceOrders";

/*
 * Mesma régua do backend (`acessoriosDaOs`): "BATERIA, ALÇA e tampa" vira três
 * itens; "SEM"/"nenhum" não é acessório. Quem decide se pode entregar é o
 * servidor — aqui é só a lista para marcar.
 */
const acessoriosDaOs = (texto) => {
  const vistos = new Set();
  return String(texto || "")
    .split(/[,;\n/+]|\s+e\s+/i)
    .map((p) => p.trim().replace(/\.$/, ""))
    .filter((p) => {
      const chave = p.toLowerCase();
      if (!p || /^(sem( acess[oó]rios?)?|nenhum|nada|-+|n\/?a)$/i.test(p) || vistos.has(chave)) return false;
      vistos.add(chave);
      return true;
    });
};

const urlDaFoto = (nome) => `${process.env.REACT_APP_BACKEND_URL}/public/${encodeURIComponent(nome)}`;

const lerFotos = (bruto) => {
  try {
    const lista = typeof bruto === "string" ? JSON.parse(bruto) : bruto;
    return Array.isArray(lista) ? lista.filter((f) => typeof f === "string") : [];
  } catch {
    return [];
  }
};

/**
 * Entrega ao cliente (2026-11-30, documento da Rapha Tech): confere o aparelho
 * (modelo, nº de série, fotos de entrada) e marca os acessórios um a um; uma
 * SEGUNDA pessoa dá o visto. Com a opção da loja ligada, o servidor só aceita
 * com tudo marcado e conferente diferente de quem registra.
 */
const ServiceOrderEntregaDialog = ({ order, onClose, onEntregue }) => {
  const { user } = useContext(AuthContext);
  const [marcados, setMarcados] = useState({});
  const [conferente, setConferente] = useState("");
  const [usuarios, setUsuarios] = useState([]);
  const [enviando, setEnviando] = useState(false);

  const acessorios = useMemo(() => acessoriosDaOs(order?.accessories), [order]);
  const fotos = useMemo(() => lerFotos(order?.entryPhotos), [order]);

  useEffect(() => {
    if (!order) return;
    setMarcados({});
    setConferente("");
    api
      .get("/users", { params: { pageNumber: 1 } })
      .then(({ data }) => setUsuarios((data.users || []).filter((u) => u.id !== user?.id)))
      .catch(() => setUsuarios([]));
  }, [order, user]);

  if (!order) return null;

  const todosMarcados = acessorios.every((a) => marcados[a]);

  const confirmar = async () => {
    setEnviando(true);
    try {
      const { data } = await api.post(`/service-orders/${order.id}/entrega`, {
        acessorios: acessorios.filter((a) => marcados[a]),
        conferidoPorId: conferente || null,
      });
      toast.success(`O.S. ${formatOrderNumber(order.number)} entregue ao cliente.`);
      onEntregue && onEntregue(data);
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialog open={!!order} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Entregar a O.S. {formatOrderNumber(order.number)}</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" gutterBottom>
          <strong>{order.customerName}</strong> ·{" "}
          {[order.equipmentType, order.brand, order.model].filter(Boolean).join(" ") || "Equipamento"}
          {order.serialNumber ? ` · série ${order.serialNumber}` : ""}
        </Typography>

        {fotos.length > 0 && (
          <>
            <Typography variant="caption" color="textSecondary">
              Como chegou (fotos de entrada) — confira se é o mesmo aparelho
            </Typography>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, margin: "4px 0 12px" }}>
              {fotos.slice(0, 8).map((nome) => (
                <a key={nome} href={urlDaFoto(nome)} target="_blank" rel="noopener noreferrer">
                  <img src={urlDaFoto(nome)} alt="Foto de entrada" style={{ width: 72, height: 72, objectFit: "cover", borderRadius: 6 }} />
                </a>
              ))}
            </div>
          </>
        )}

        <Typography variant="subtitle2">Acessórios</Typography>
        {acessorios.length ? (
          <>
            {acessorios.map((a) => (
              <FormControlLabel
                key={a}
                style={{ display: "flex" }}
                control={
                  <Checkbox
                    color="primary"
                    checked={!!marcados[a]}
                    onChange={(e) => setMarcados((m) => ({ ...m, [a]: e.target.checked }))}
                  />
                }
                label={a}
              />
            ))}
            {!todosMarcados && (
              <Typography variant="caption" style={{ color: "#B45309" }}>
                Marque cada acessório conforme devolve ao cliente.
              </Typography>
            )}
          </>
        ) : (
          <Typography variant="body2" color="textSecondary">
            Nenhum acessório registrado na entrada.
          </Typography>
        )}

        <TextField
          select
          label="Segunda conferência (quem conferiu)"
          value={conferente}
          onChange={(e) => setConferente(e.target.value)}
          variant="outlined"
          margin="dense"
          fullWidth
          style={{ marginTop: 16 }}
          helperText="Outra pessoa confere aparelho, O.S. e acessórios e carimba a O.S. impressa."
        >
          <MenuItem value="">Ninguém</MenuItem>
          {usuarios.map((u) => (
            <MenuItem key={u.id} value={u.id}>
              {u.name}
            </MenuItem>
          ))}
        </TextField>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={enviando}>
          Cancelar
        </Button>
        <Button
          color="primary"
          variant="contained"
          onClick={confirmar}
          disabled={enviando}
          startIcon={enviando ? <CircularProgress size={16} /> : undefined}
        >
          Confirmar entrega
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ServiceOrderEntregaDialog;
