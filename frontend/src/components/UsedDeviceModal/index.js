import React, { useContext, useEffect, useState } from "react";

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
import Typography from "@material-ui/core/Typography";
import CircularProgress from "@material-ui/core/CircularProgress";
import { makeStyles } from "@material-ui/core/styles";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { toast } from "react-toastify";
import { AuthContext } from "../../context/Auth/AuthContext";
import { valorEmReais } from "../../helpers/valorEmReais";
import {
  ACESSORIOS_DA_COMPRA,
  FORMAS_DE_PAGAMENTO,
  TIPOS_DE_APARELHO,
  condicoesDoTipo,
  usaImei,
  enviarFotos,
  imeiValido,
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
  condicao: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 4 },
  rotuloCondicao: { fontSize: "0.8125rem", fontWeight: 600, marginRight: 8, minWidth: 110 },
}));

const VAZIO = {
  sellerContactId: null,
  sellerName: "",
  sellerDocument: "",
  sellerRg: "",
  sellerPhone: "",
  sellerAddress: "",
  deviceType: "celular",
  brand: "",
  model: "",
  capacity: "",
  color: "",
  imei1: "",
  imei2: "",
  batteryHealth: "",
  batteryCycles: "",
  purchasePrice: "",
  purchasePaymentMethod: "PIX",
  askingPrice: "",
  accessories: [],
  accessoriesOther: "",
  conditions: { marcasDeUso: null, tela: null, cameras: null, biometria: null, teclado: null, trackpad: null, portas: null },
  technicalNote: "",
  notes: "",
};

/**
 * Compra de aparelho usado (o "Termo de Aquisição") e a edição dele.
 *
 * O valor pago vira despesa no Caixa e o custo base do aparelho. Na EDIÇÃO só
 * admin corrige o valor pago (o servidor ignora para os outros), e quem não é
 * admin nem o vê: custo é sigiloso.
 */
const UsedDeviceModal = ({ open, onClose, aparelho, onSalvo }) => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);
  const admin = user.profile === "admin";
  const editando = Boolean(aparelho);

  const [form, setForm] = useState(VAZIO);
  const [salvando, setSalvando] = useState(false);
  // Compra nova: fotos esperando o aparelho existir. Edição: as já salvas.
  const [fotosPendentes, setFotosPendentes] = useState([]);
  const [fotosSalvas, setFotosSalvas] = useState([]);

  useEffect(() => {
    if (!open) return;
    setFotosPendentes([]);
    setFotosSalvas((aparelho?.photos || []).filter((f) => f.stage === "compra"));
    if (!aparelho) {
      setForm(VAZIO);
      return;
    }
    setForm({
      ...VAZIO,
      ...Object.fromEntries(
        Object.keys(VAZIO).map((k) => [k, aparelho[k] ?? VAZIO[k]])
      ),
      batteryHealth: aparelho.batteryHealth ?? "",
      batteryCycles: aparelho.batteryCycles ?? "",
      deviceType: aparelho.deviceType || "celular",
      purchasePrice: aparelho.purchasePrice ?? "",
      askingPrice: aparelho.askingPrice ?? "",
      conditions: { ...VAZIO.conditions, ...(aparelho.conditions || {}) },
    });
  }, [open, aparelho]);

  const muda = (campo) => (e) => setForm((f) => ({ ...f, [campo]: e.target.value }));

  const alternarAcessorio = (chave) =>
    setForm((f) => ({
      ...f,
      accessories: f.accessories.includes(chave)
        ? f.accessories.filter((a) => a !== chave)
        : [...f.accessories, chave],
    }));

  const marcarCondicao = (campo, chave) =>
    setForm((f) => ({
      ...f,
      conditions: {
        ...f.conditions,
        [campo]: f.conditions[campo] === chave ? null : chave,
      },
    }));

  const escolherContato = (c) => {
    if (!c) {
      setForm((f) => ({ ...f, sellerContactId: null }));
      return;
    }
    setForm((f) => ({
      ...f,
      sellerContactId: c.id,
      sellerName: c.name || f.sellerName,
      sellerPhone: c.number || f.sellerPhone,
      sellerDocument: c.document || f.sellerDocument,
      sellerAddress: c.enderecoTexto || f.sellerAddress,
    }));
  };

  const salvar = async () => {
    setSalvando(true);
    try {
      const corpo = {
        ...form,
        purchasePrice: valorEmReais(form.purchasePrice),
        askingPrice: form.askingPrice === "" ? null : valorEmReais(form.askingPrice),
      };
      if (editando && !admin) delete corpo.purchasePrice;
      let { data } = editando
        ? await api.put(`/used-devices/${aparelho.id}`, corpo)
        : await api.post("/used-devices", corpo);
      // As fotos sobem ANTES de avisar quem chamou: a página baixa o termo logo
      // em seguida, e o anexo tem de sair com elas.
      if (!editando && fotosPendentes.length) {
        try {
          data = await enviarFotos(data.id, "compra", fotosPendentes.map((f) => f.blob));
        } catch (err) {
          toastError(err);
          toast.warning("Compra registrada, mas as fotos não subiram. Adicione no detalhe do aparelho.");
        }
      }
      onSalvo && onSalvo(data, !editando);
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const comImei = usaImei(form.deviceType);
  const ehNotebook = form.deviceType === "notebook";
  const imeiSuspeito = comImei && form.imei1 && !imeiValido(form.imei1);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth scroll="paper">
      <DialogTitle>
        {editando ? `Aparelho nº ${aparelho.numero}` : "Comprar aparelho usado"}
      </DialogTitle>
      <DialogContent dividers>
        <div className={classes.secao}>1. Vendedor (quem entrega o aparelho)</div>
        <Grid container spacing={1}>
          <Grid item xs={12}>
            <ContatoPicker
              label="Buscar contato do CRM (opcional)"
              onPick={escolherContato}
            />
          </Grid>
          <Grid item xs={12} sm={8}>
            <TextField label="Nome completo" value={form.sellerName} onChange={muda("sellerName")} variant="outlined" margin="dense" fullWidth required />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField label="CPF" value={form.sellerDocument} onChange={muda("sellerDocument")} variant="outlined" margin="dense" fullWidth />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField label="RG" value={form.sellerRg} onChange={muda("sellerRg")} variant="outlined" margin="dense" fullWidth />
          </Grid>
          <Grid item xs={12} sm={8}>
            <TextField label="Telefone / WhatsApp" value={form.sellerPhone} onChange={muda("sellerPhone")} variant="outlined" margin="dense" fullWidth />
          </Grid>
          <Grid item xs={12}>
            <TextField label="Endereço" value={form.sellerAddress} onChange={muda("sellerAddress")} variant="outlined" margin="dense" fullWidth />
          </Grid>
        </Grid>

        <div className={classes.secao}>2. Aparelho</div>
        <Grid container spacing={1}>
          <Grid item xs={12} sm={4}>
            <TextField select label="Tipo" value={form.deviceType} onChange={muda("deviceType")} variant="outlined" margin="dense" fullWidth>
              {TIPOS_DE_APARELHO.map((t) => (
                <MenuItem key={t.chave} value={t.chave}>{t.rotulo}</MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid item xs={12} sm={8} />
          <Grid item xs={12} sm={4}>
            <TextField label="Marca" value={form.brand} onChange={muda("brand")} variant="outlined" margin="dense" fullWidth placeholder="Apple" />
          </Grid>
          <Grid item xs={12} sm={8}>
            <TextField label="Modelo" value={form.model} onChange={muda("model")} variant="outlined" margin="dense" fullWidth required placeholder={ehNotebook ? "MacBook Air M1 13\"" : "iPhone 11"} />
          </Grid>
          <Grid item xs={6} sm={4}>
            <TextField label="Capacidade" value={form.capacity} onChange={muda("capacity")} variant="outlined" margin="dense" fullWidth placeholder={ehNotebook ? "8 GB / 256 GB" : "128 GB"} />
          </Grid>
          <Grid item xs={6} sm={4}>
            <TextField label="Cor" value={form.color} onChange={muda("color")} variant="outlined" margin="dense" fullWidth />
          </Grid>
          <Grid item xs={6} sm={4}>
            <TextField label="Saúde da bateria (%)" value={form.batteryHealth} onChange={muda("batteryHealth")} variant="outlined" margin="dense" fullWidth type="number" inputProps={{ min: 0, max: 100 }} />
          </Grid>
          {ehNotebook && (
            <Grid item xs={6} sm={4}>
              <TextField label="Ciclos de bateria" value={form.batteryCycles} onChange={muda("batteryCycles")} variant="outlined" margin="dense" fullWidth type="number" inputProps={{ min: 0 }} helperText="Informações do Sistema › Energia" />
            </Grid>
          )}
          <Grid item xs={12} sm={6}>
            <TextField
              label={comImei ? "IMEI 1" : "Número de série"}
              value={form.imei1}
              onChange={muda("imei1")}
              variant="outlined"
              margin="dense"
              fullWidth
              required
              error={Boolean(imeiSuspeito)}
              helperText={
                imeiSuspeito
                  ? "Confira: não parece um IMEI válido (15 dígitos)."
                  : comImei
                  ? "Disque *#06# no aparelho."
                  : ehNotebook
                  ? "No Mac: menu Apple › Sobre Este Mac."
                  : "Na etiqueta ou nas configurações do aparelho."
              }
            />
          </Grid>
          {comImei && (
            <Grid item xs={12} sm={6}>
              <TextField label="IMEI 2" value={form.imei2} onChange={muda("imei2")} variant="outlined" margin="dense" fullWidth />
            </Grid>
          )}
          {(!editando || admin) && (
            <>
              <Grid item xs={12} sm={4}>
                <TextField
                  label="Valor pago ao vendedor"
                  value={form.purchasePrice}
                  onChange={muda("purchasePrice")}
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  required
                  InputProps={{ startAdornment: <span style={{ marginRight: 4 }}>R$</span> }}
                  helperText="Vira o custo base e uma despesa no Caixa."
                />
              </Grid>
              {!editando && (
                <Grid item xs={12} sm={4}>
                  <TextField select label="Pago com" value={form.purchasePaymentMethod} onChange={muda("purchasePaymentMethod")} variant="outlined" margin="dense" fullWidth>
                    {FORMAS_DE_PAGAMENTO.map((f) => (
                      <MenuItem key={f} value={f}>{f}</MenuItem>
                    ))}
                  </TextField>
                </Grid>
              )}
            </>
          )}
          <Grid item xs={12} sm={4}>
            <TextField
              label="Preço de venda pretendido"
              value={form.askingPrice}
              onChange={muda("askingPrice")}
              variant="outlined"
              margin="dense"
              fullWidth
              InputProps={{ startAdornment: <span style={{ marginRight: 4 }}>R$</span> }}
              helperText="Opcional; sugerido na hora de vender."
            />
          </Grid>
        </Grid>

        <Typography variant="body2" style={{ marginTop: 8, fontWeight: 600 }}>Acompanha</Typography>
        <div>
          {ACESSORIOS_DA_COMPRA.map((a) => (
            <FormControlLabel
              key={a.chave}
              control={<Checkbox size="small" color="primary" checked={form.accessories.includes(a.chave)} onChange={() => alternarAcessorio(a.chave)} />}
              label={a.rotulo}
            />
          ))}
          <TextField label="Outros" value={form.accessoriesOther} onChange={muda("accessoriesOther")} margin="dense" size="small" />
        </div>

        <div className={classes.secao}>3. Condições declaradas e verificadas</div>
        {condicoesDoTipo(form.deviceType).map((c) => (
          <div key={c.campo} className={classes.condicao}>
            <span className={classes.rotuloCondicao}>{c.rotulo}</span>
            {c.opcoes.map((o) => (
              <FormControlLabel
                key={o.chave}
                control={<Checkbox size="small" color="primary" checked={form.conditions[c.campo] === o.chave} onChange={() => marcarCondicao(c.campo, o.chave)} />}
                label={o.rotulo}
              />
            ))}
          </div>
        ))}
        <TextField label="Observação técnica" value={form.technicalNote} onChange={muda("technicalNote")} variant="outlined" margin="dense" fullWidth multiline minRows={2} />
        <div className={classes.secao}>4. Fotos do aparelho recebido</div>
        {editando ? (
          <UsedDevicePhotos
            etapa="compra"
            salvas={fotosSalvas}
            aparelhoId={aparelho.id}
            onAtualizado={(data) => setFotosSalvas((data.photos || []).filter((f) => f.stage === "compra"))}
            podeAdicionar={aparelho.status !== "cancelado"}
            podeApagar={(f) => admin || f.userId === user.id}
          />
        ) : (
          <UsedDevicePhotos etapa="compra" pendentes={fotosPendentes} onPendentes={setFotosPendentes} />
        )}
        <TextField label="Anotação interna (não vai no termo)" value={form.notes} onChange={muda("notes")} variant="outlined" margin="dense" fullWidth multiline minRows={2} />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={salvando}>Cancelar</Button>
        <Button onClick={salvar} color="primary" variant="contained" disabled={salvando}>
          {salvando ? <CircularProgress size={20} /> : editando ? "Salvar" : "Registrar compra"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default UsedDeviceModal;
