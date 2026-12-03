import React, { useEffect, useRef, useState } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Grid from "@material-ui/core/Grid";
import MenuItem from "@material-ui/core/MenuItem";
import Checkbox from "@material-ui/core/Checkbox";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import CircularProgress from "@material-ui/core/CircularProgress";
import Autocomplete from "@material-ui/lab/Autocomplete";
import { makeStyles } from "@material-ui/core/styles";
import { toast } from "react-toastify";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { valorEmReais } from "../../helpers/valorEmReais";
import {
  ACESSORIOS_DA_VENDA,
  FORMAS_DE_PAGAMENTO,
  baixarTermo,
  enviarFotos,
  rotuloDoIdentificador,
} from "../../helpers/aparelhosUsados";
import ContatoPicker from "../ContatoPicker";
import UsedDevicePhotos from "../UsedDevicePhotos";

const useStyles = makeStyles((theme) => ({
  secao: {
    fontSize: 11,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: 0.8,
    color: theme.palette.text.secondary,
    margin: theme.spacing(2, 0, 0.5),
  },
  opcao: { display: "flex", flexDirection: "column" },
  imei: { fontSize: 12, opacity: 0.7, fontVariantNumeric: "tabular-nums" },
}));

const VAZIO = {
  buyerContactId: null,
  buyerName: "",
  buyerDocument: "",
  buyerRg: "",
  buyerPhone: "",
  buyerAddress: "",
  salePrice: "",
  salePaymentMethod: "PIX",
  saleAccessories: [],
  warrantyDays: "",
  batteryHealth: "",
};

/**
 * Venda de aparelho usado. O aparelho é procurado entre os DISPONÍVEIS pelo
 * IMEI (ou modelo). O termo gerado no fim leva só o preço final: o custo não
 * passa por esta tela em momento nenhum.
 */
const UsedDeviceSellModal = ({ open, onClose, aparelho: inicial, onVendido }) => {
  const classes = useStyles();

  const [aparelho, setAparelho] = useState(null);
  const [busca, setBusca] = useState("");
  const [opcoes, setOpcoes] = useState([]);
  const [form, setForm] = useState(VAZIO);
  const garantiaPadrao = useRef(null);
  const [salvando, setSalvando] = useState(false);
  const [vendido, setVendido] = useState(null);
  // A foto da venda só pode ser gravada depois da venda (o servidor recusa
  // antes): fica aqui e sobe logo depois de registrar.
  const [fotos, setFotos] = useState([]);

  useEffect(() => {
    if (!open) return;
    setVendido(null);
    setFotos([]);
    setAparelho(inicial || null);
    setForm({
      ...VAZIO,
      salePrice: inicial?.askingPrice ? String(inicial.askingPrice).replace(".", ",") : "",
      batteryHealth: inicial?.batteryHealth ?? "",
      // A garantia escolhida no cadastro vence a padrão da loja.
      warrantyDays: inicial?.warrantyPlanDays ?? "",
    });
    api
      .get("/used-devices/settings")
      .then(({ data }) => {
        garantiaPadrao.current = data.garantiaDias;
        setForm((f) => ({ ...f, warrantyDays: f.warrantyDays === "" ? data.garantiaDias : f.warrantyDays }));
      })
      .catch(() => {});
  }, [open, inicial]);

  useEffect(() => {
    if (!open || inicial) return undefined;
    let ativo = true;
    const t = setTimeout(async () => {
      try {
        const { data } = await api.get("/used-devices", {
          params: { status: "disponivel", searchParam: busca || undefined },
        });
        if (ativo) setOpcoes(data.devices || []);
      } catch {
        if (ativo) setOpcoes([]);
      }
    }, 300);
    return () => {
      ativo = false;
      clearTimeout(t);
    };
  }, [busca, open, inicial]);

  const muda = (campo) => (e) => setForm((f) => ({ ...f, [campo]: e.target.value }));

  const escolherAparelho = (a) => {
    setAparelho(a);
    if (a) {
      setForm((f) => ({
        ...f,
        salePrice: a.askingPrice ? String(a.askingPrice).replace(".", ",") : f.salePrice,
        batteryHealth: a.batteryHealth ?? "",
        warrantyDays: a.warrantyPlanDays ?? garantiaPadrao.current ?? f.warrantyDays,
      }));
    }
  };

  const escolherContato = (c) => {
    if (!c) {
      setForm((f) => ({ ...f, buyerContactId: null }));
      return;
    }
    setForm((f) => ({
      ...f,
      buyerContactId: c.id,
      buyerName: c.name || f.buyerName,
      buyerPhone: c.number || f.buyerPhone,
      buyerDocument: c.document || f.buyerDocument,
      buyerAddress: c.enderecoTexto || f.buyerAddress,
    }));
  };

  const alternarAcessorio = (chave) =>
    setForm((f) => ({
      ...f,
      saleAccessories: f.saleAccessories.includes(chave)
        ? f.saleAccessories.filter((a) => a !== chave)
        : [...f.saleAccessories, chave],
    }));

  const vender = async () => {
    if (!aparelho) {
      toast.error("Escolha o aparelho pelo IMEI, número de série ou modelo.");
      return;
    }
    setSalvando(true);
    try {
      let { data } = await api.post(`/used-devices/${aparelho.id}/sell`, {
        ...form,
        salePrice: valorEmReais(form.salePrice),
      });
      if (fotos.length) {
        try {
          data = await enviarFotos(data.id, "venda", fotos.map((f) => f.blob));
        } catch (err) {
          toastError(err);
          toast.warning("Venda registrada, mas as fotos não subiram. Adicione no detalhe do aparelho.");
        }
      }
      setVendido(data);
      onVendido && onVendido(data);
      toast.success("Venda registrada e lançada no Caixa.");
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const termo = async () => {
    try {
      await baixarTermo(vendido, "venda");
    } catch (err) {
      toastError(err);
    }
  };

  if (vendido) {
    return (
      <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
        <DialogTitle>Venda registrada</DialogTitle>
        <DialogContent>
          Aparelho nº {vendido.numero} ({vendido.rotulo}) vendido para {vendido.buyerName}. Imprima o
          termo de venda e garantia para o cliente assinar — ele traz só o valor da venda.
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Fechar</Button>
          <Button variant="contained" color="primary" onClick={termo}>Baixar termo de venda</Button>
        </DialogActions>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth scroll="paper">
      <DialogTitle>Vender aparelho usado</DialogTitle>
      <DialogContent dividers>
        <div className={classes.secao}>Aparelho</div>
        {inicial ? (
          <div>
            <strong>Nº {inicial.numero}</strong> · {inicial.rotulo}
            <div className={classes.imei}>{rotuloDoIdentificador(inicial.deviceType)} {inicial.imei1}</div>
          </div>
        ) : (
          <Autocomplete
            options={opcoes}
            value={aparelho}
            filterOptions={(x) => x}
            getOptionLabel={(a) => (a ? `${a.numero} · ${a.rotulo} · ${rotuloDoIdentificador(a.deviceType)} ${a.imei1 || "-"}` : "")}
            getOptionSelected={(o, v) => o.id === v.id}
            onInputChange={(e, valor, motivo) => {
              if (motivo === "input") setBusca(valor);
            }}
            onChange={(e, a) => escolherAparelho(a)}
            noOptionsText="Nenhum aparelho disponível com esse IMEI/modelo"
            renderOption={(a) => (
              <div className={classes.opcao}>
                <span>Nº {a.numero} · {a.rotulo}</span>
                <span className={classes.imei}>IMEI {a.imei1 || "-"}{a.imei2 ? ` / ${a.imei2}` : ""}</span>
              </div>
            )}
            renderInput={(params) => (
              <TextField {...params} label="Buscar no estoque pelo IMEI ou modelo" variant="outlined" margin="dense" autoFocus />
            )}
          />
        )}

        <div className={classes.secao}>Comprador</div>
        <Grid container spacing={1}>
          <Grid item xs={12}>
            <ContatoPicker label="Buscar contato do CRM (opcional)" onPick={escolherContato} />
          </Grid>
          <Grid item xs={12} sm={8}>
            <TextField label="Nome completo" value={form.buyerName} onChange={muda("buyerName")} variant="outlined" margin="dense" fullWidth required />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField label="CPF" value={form.buyerDocument} onChange={muda("buyerDocument")} variant="outlined" margin="dense" fullWidth />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField label="RG" value={form.buyerRg} onChange={muda("buyerRg")} variant="outlined" margin="dense" fullWidth />
          </Grid>
          <Grid item xs={12} sm={8}>
            <TextField label="Telefone / WhatsApp" value={form.buyerPhone} onChange={muda("buyerPhone")} variant="outlined" margin="dense" fullWidth />
          </Grid>
          <Grid item xs={12}>
            <TextField label="Endereço" value={form.buyerAddress} onChange={muda("buyerAddress")} variant="outlined" margin="dense" fullWidth />
          </Grid>
        </Grid>

        <div className={classes.secao}>Venda</div>
        <Grid container spacing={1}>
          <Grid item xs={12} sm={4}>
            <TextField
              label="Valor da venda"
              value={form.salePrice}
              onChange={muda("salePrice")}
              variant="outlined"
              margin="dense"
              fullWidth
              required
              InputProps={{ startAdornment: <span style={{ marginRight: 4 }}>R$</span> }}
            />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField select label="Forma de pagamento" value={form.salePaymentMethod} onChange={muda("salePaymentMethod")} variant="outlined" margin="dense" fullWidth>
              {FORMAS_DE_PAGAMENTO.map((f) => (
                <MenuItem key={f} value={f}>{f}</MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid item xs={6} sm={2}>
            <TextField label="Garantia (dias)" type="number" value={form.warrantyDays} onChange={muda("warrantyDays")} variant="outlined" margin="dense" fullWidth inputProps={{ min: 0 }} />
          </Grid>
          {aparelho?.condition !== "novo" && (
          <Grid item xs={6} sm={2}>
            <TextField label="Bateria (%)" type="number" value={form.batteryHealth} onChange={muda("batteryHealth")} variant="outlined" margin="dense" fullWidth inputProps={{ min: 0, max: 100 }} />
          </Grid>
          )}
          <Grid item xs={12}>
            <span style={{ fontSize: 13, fontWeight: 600, marginRight: 8 }}>Acompanha</span>
            {ACESSORIOS_DA_VENDA.map((a) => (
              <FormControlLabel
                key={a.chave}
                control={<Checkbox size="small" color="primary" checked={form.saleAccessories.includes(a.chave)} onChange={() => alternarAcessorio(a.chave)} />}
                label={a.rotulo}
              />
            ))}
          </Grid>
        </Grid>

        <div className={classes.secao}>Fotos do aparelho entregue ao cliente</div>
        <UsedDevicePhotos etapa="venda" pendentes={fotos} onPendentes={setFotos} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={salvando}>Cancelar</Button>
        <Button onClick={vender} color="primary" variant="contained" disabled={salvando || !aparelho}>
          {salvando ? <CircularProgress size={20} /> : "Registrar venda"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default UsedDeviceSellModal;
