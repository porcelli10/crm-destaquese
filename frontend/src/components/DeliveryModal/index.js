import React, { useEffect, useState } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Grid from "@material-ui/core/Grid";
import MenuItem from "@material-ui/core/MenuItem";
import CircularProgress from "@material-ui/core/CircularProgress";
import ToggleButton from "@material-ui/lab/ToggleButton";
import ToggleButtonGroup from "@material-ui/lab/ToggleButtonGroup";
import { makeStyles } from "@material-ui/core/styles";
import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import ContatoPicker from "../ContatoPicker";
import MapaAoVivo from "../MapaAoVivo";

const useStyles = makeStyles((theme) => ({
  secao: {
    fontSize: 11,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: 0.8,
    color: theme.palette.text.secondary,
    margin: theme.spacing(2, 0, 0.5),
  },
  dica: { fontSize: 12, opacity: 0.75, margin: theme.spacing(0.5, 0) },
}));

const VAZIO = {
  kind: "entrega",
  contactId: null,
  customerName: "",
  customerPhone: "",
  address: "",
  courierId: "",
  notes: "",
  destLat: null,
  destLng: null,
};

/**
 * Nova entrega/busca, ou edição de uma que ainda não terminou.
 *
 * O DESTINO não sai de geocodificação do endereço (mandaria o endereço do
 * cliente a um serviço de terceiro). Ele vem da localização que o próprio
 * cliente mandou na conversa, de um link do Maps colado, ou de um clique no
 * mapa. Sem destino a entrega funciona — só não há aviso automático de
 * "chegando" nem distância.
 */
const DeliveryModal = ({ open, onClose, entrega, ticket, onSalvo }) => {
  const classes = useStyles();
  const editando = Boolean(entrega);

  const [form, setForm] = useState(VAZIO);
  const [motoboys, setMotoboys] = useState([]);
  const [linkDestino, setLinkDestino] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [buscandoLocal, setBuscandoLocal] = useState(false);

  useEffect(() => {
    if (!open) return;
    setLinkDestino("");
    if (entrega) {
      setForm({
        ...VAZIO,
        kind: entrega.kind,
        contactId: entrega.contactId,
        customerName: entrega.customerName || "",
        customerPhone: entrega.customerPhone || "",
        address: entrega.address || "",
        courierId: entrega.courier?.id || "",
        notes: entrega.notes || "",
        destLat: entrega.destLat,
        destLng: entrega.destLng,
      });
    } else {
      setForm({
        ...VAZIO,
        customerName: ticket?.contact?.name || "",
        customerPhone: ticket?.contact?.number || "",
      });
    }
    api
      .get("/deliveries/couriers")
      .then(({ data }) => setMotoboys(data.filter((m) => m.active)))
      .catch(() => setMotoboys([]));
  }, [open, entrega, ticket]);

  const muda = (campo) => (e) => setForm((f) => ({ ...f, [campo]: e.target.value }));

  const ticketId = entrega?.ticketId || ticket?.id || null;

  const usarLocalDoCliente = async () => {
    setBuscandoLocal(true);
    try {
      const { data } = await api.get("/deliveries/customer-location", { params: { ticketId } });
      if (!data) {
        toast.info("O cliente ainda não mandou a localização nesta conversa. Peça a ele: anexo › Localização.");
        return;
      }
      setForm((f) => ({ ...f, destLat: data.lat, destLng: data.lng }));
      toast.success("Destino: a localização que o cliente mandou.");
    } catch (err) {
      toastError(err);
    } finally {
      setBuscandoLocal(false);
    }
  };

  const salvar = async () => {
    setSalvando(true);
    try {
      const corpo = {
        kind: form.kind,
        customerName: form.customerName,
        customerPhone: form.customerPhone,
        address: form.address,
        notes: form.notes,
        courierId: form.courierId || null,
        ...(linkDestino.trim()
          ? { destino: linkDestino.trim() }
          : { destLat: form.destLat, destLng: form.destLng }),
      };
      if (!editando) {
        if (ticket?.id) corpo.ticketId = ticket.id;
        else if (form.contactId) corpo.contactId = form.contactId;
      }
      const { data } = editando
        ? await api.put(`/deliveries/${entrega.id}`, corpo)
        : await api.post("/deliveries", corpo);
      onSalvo && onSalvo(data);
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const destino = form.destLat !== null && form.destLat !== undefined ? { lat: form.destLat, lng: form.destLng } : null;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth scroll="paper">
      <DialogTitle>{editando ? `Entrega nº ${entrega.numero}` : "Nova entrega ou busca"}</DialogTitle>
      <DialogContent dividers>
        <ToggleButtonGroup
          exclusive
          size="small"
          value={form.kind}
          onChange={(e, v) => v && setForm((f) => ({ ...f, kind: v }))}
        >
          <ToggleButton value="entrega">Entrega (loja → cliente)</ToggleButton>
          <ToggleButton value="busca">Busca (cliente → loja)</ToggleButton>
        </ToggleButtonGroup>

        <div className={classes.secao}>Cliente</div>
        <Grid container spacing={1}>
          {!editando && !ticket && (
            <Grid item xs={12}>
              <ContatoPicker
                label="Buscar contato do CRM"
                onPick={(c) =>
                  c &&
                  setForm((f) => ({
                    ...f,
                    contactId: c.id,
                    customerName: c.name || f.customerName,
                    customerPhone: c.number || f.customerPhone,
                    address: c.enderecoTexto || f.address,
                  }))
                }
              />
            </Grid>
          )}
          <Grid item xs={12} sm={7}>
            <TextField label="Nome" value={form.customerName} onChange={muda("customerName")} variant="outlined" margin="dense" fullWidth required />
          </Grid>
          <Grid item xs={12} sm={5}>
            <TextField label="Telefone" value={form.customerPhone} onChange={muda("customerPhone")} variant="outlined" margin="dense" fullWidth />
          </Grid>
          <Grid item xs={12}>
            <TextField label="Endereço (para o motoboy)" value={form.address} onChange={muda("address")} variant="outlined" margin="dense" fullWidth />
          </Grid>
        </Grid>

        <div className={classes.secao}>Destino no mapa</div>
        <div className={classes.dica}>
          Com o destino marcado, o cliente recebe "chegando" sozinho quando o motoboy estiver a 300 m.
          Clique no mapa, cole o link do Google Maps ou use a localização que o cliente mandou.
        </div>
        <Grid container spacing={1} alignItems="center">
          <Grid item xs={12} sm={ticketId ? 7 : 12}>
            <TextField
              label="Link do Google Maps ou coordenadas (opcional)"
              value={linkDestino}
              onChange={(e) => setLinkDestino(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
              size="small"
            />
          </Grid>
          {ticketId && (
            <Grid item xs={12} sm={5}>
              <Button fullWidth variant="outlined" color="primary" onClick={usarLocalDoCliente} disabled={buscandoLocal}>
                Usar localização do cliente
              </Button>
            </Grid>
          )}
        </Grid>
        <MapaAoVivo
          altura={260}
          destino={destino}
          enquadrarSempre
          onClick={(lat, lng) => {
            setLinkDestino("");
            setForm((f) => ({ ...f, destLat: lat, destLng: lng }));
          }}
        />
        {destino && (
          <Button size="small" onClick={() => setForm((f) => ({ ...f, destLat: null, destLng: null }))}>
            Tirar destino
          </Button>
        )}

        <div className={classes.secao}>Motoboy</div>
        <Grid container spacing={1}>
          <Grid item xs={12} sm={6}>
            <TextField select label="Motoboy" value={form.courierId} onChange={muda("courierId")} variant="outlined" margin="dense" fullWidth helperText={motoboys.length ? "Pode escolher depois, antes de sair." : "Cadastre os motoboys no botão Motoboys."}>
              <MenuItem value="">Escolher depois</MenuItem>
              {motoboys.map((m) => (
                <MenuItem key={m.id} value={m.id}>{m.name}</MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField label="Observação interna" value={form.notes} onChange={muda("notes")} variant="outlined" margin="dense" fullWidth />
          </Grid>
        </Grid>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={salvando}>Cancelar</Button>
        <Button onClick={salvar} color="primary" variant="contained" disabled={salvando}>
          {salvando ? <CircularProgress size={20} /> : editando ? "Salvar" : "Criar"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default DeliveryModal;
