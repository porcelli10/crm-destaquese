import React, { useState, useEffect, useCallback } from "react";

import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import Grid from "@material-ui/core/Grid";
import IconButton from "@material-ui/core/IconButton";
import Typography from "@material-ui/core/Typography";
import MenuItem from "@material-ui/core/MenuItem";
import CircularProgress from "@material-ui/core/CircularProgress";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import AddIcon from "@material-ui/icons/Add";
import PictureAsPdfIcon from "@material-ui/icons/PictureAsPdf";
import SendIcon from "@material-ui/icons/Send";
import { makeStyles } from "@material-ui/core/styles";

import { toast } from "react-toastify";
import LinkOutlinedIcon from "@material-ui/icons/LinkOutlined";
import ProductPicker from "../ProductPicker";
import {
  CHECKLIST_ITENS,
  ESTADOS,
  parseChecklist,
  serializeChecklist,
} from "../../helpers/serviceOrderChecklist";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import {
  SERVICE_ORDER_STATUSES,
  statusLabel,
  formatMoney,
  openServiceOrderPdf,
  fetchNotifiedStatuses,
} from "../../helpers/serviceOrders";

const useStyles = makeStyles((theme) => ({
  sectionTitle: {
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
  itemRow: {
    display: "flex",
    alignItems: "flex-start",
    gap: 8,
    marginBottom: 8,
  },
  totals: {
    textAlign: "right",
    marginTop: theme.spacing(1),
  },
  total: {
    fontSize: 18,
    fontWeight: 700,
    color: theme.palette.primary.main,
  },
}));

const emptyOrder = {
  status: "aberto",
  customerName: "",
  customerPhone: "",
  customerDocument: "",
  address: "",
  equipmentType: "",
  brand: "",
  model: "",
  serialNumber: "",
  accessories: "",
  condition: "",
  devicePassword: "",
  reportedIssue: "",
  diagnosis: "",
  solution: "",
  internalNotes: "",
  discount: 0,
  paymentMethod: "",
  warrantyDays: 0,
  deliveryForecast: "",
};

const emptyItem = {
  productId: null,
  description: "",
  type: "servico",
  quantity: 1,
  unitPrice: 0,
};

const toNumber = (value) => {
  const parsed = parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const ServiceOrderModal = ({
  open,
  onClose,
  serviceOrderId,
  // Pré-preenchimento quando a O.S. nasce de um atendimento.
  initialData,
  onSaved,
}) => {
  const classes = useStyles();

  const [order, setOrder] = useState(emptyOrder);
  const [checklist, setChecklist] = useState({});
  const [tecnicos, setTecnicos] = useState([]);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [savedId, setSavedId] = useState(null);
  const [savedNumber, setSavedNumber] = useState(null);
  // Status como está no banco — serve para saber se o salvamento vai mudar de
  // status (e, com isso, disparar o aviso automático ao cliente).
  const [savedStatus, setSavedStatus] = useState(null);
  const [notifiedStatuses, setNotifiedStatuses] = useState([]);

  const fetchOrder = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get(`/service-orders/${serviceOrderId}`);
      setOrder({
        ...emptyOrder,
        ...data,
        discount: toNumber(data.discount),
        warrantyDays: data.warrantyDays || 0,
        deliveryForecast: data.deliveryForecast
          ? String(data.deliveryForecast).slice(0, 10)
          : "",
      });
      setChecklist(parseChecklist(data.checklist));
      setItems(
        (data.items || []).map((item) => ({
          productId: item.productId || null,
          description: item.description,
          type: item.type || "servico",
          quantity: toNumber(item.quantity),
          unitPrice: toNumber(item.unitPrice),
        }))
      );
      setSavedId(data.id);
      setSavedNumber(data.number);
      setSavedStatus(data.status);
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  }, [serviceOrderId]);

  // Só para o aviso "o cliente será avisado" — se a busca falhar, o modal
  // continua funcionando, apenas sem a dica.
  useEffect(() => {
    if (!open) return;

    fetchNotifiedStatuses()
      .then(setNotifiedStatuses)
      .catch(() => setNotifiedStatuses([]));

    api
      .get("/users", { params: { pageNumber: 1 } })
      .then(({ data }) => setTecnicos(data.users || []))
      .catch(() => setTecnicos([]));
  }, [open]);

  useEffect(() => {
    if (!open) return;

    if (serviceOrderId) {
      fetchOrder();
      return;
    }

    setOrder({ ...emptyOrder, ...(initialData || {}) });
    setChecklist({});
    setItems([]);
    setSavedId(null);
    setSavedNumber(null);
    setSavedStatus(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, serviceOrderId, fetchOrder]);

  const handleChange = (field) => (event) => {
    setOrder((prev) => ({ ...prev, [field]: event.target.value }));
  };

  const handleItemChange = (index, field, value) => {
    setItems((prev) =>
      prev.map((item, i) => (i === index ? { ...item, [field]: value } : item))
    );
  };

  /*
   * Escolher do catálogo preenche a linha inteira: descrição, preço de venda e
   * tipo. O preço continua editável — desconto e negociação acontecem, e
   * travar o valor no cadastro obrigaria a mexer no produto para dar um
   * abatimento numa O.S.
   */
  const handlePickProduct = (index, produto) => {
    setItems((prev) =>
      prev.map((item, i) =>
        i === index
          ? {
              ...item,
              productId: produto.id,
              description: produto.name,
              type: produto.type || item.type,
              unitPrice: toNumber(produto.salePrice) || item.unitPrice,
            }
          : item
      )
    );
  };

  const handleAddItem = () => setItems((prev) => [...prev, { ...emptyItem }]);

  const handleRemoveItem = (index) =>
    setItems((prev) => prev.filter((_, i) => i !== index));

  const subtotal = items.reduce(
    (acc, item) => acc + toNumber(item.quantity) * toNumber(item.unitPrice),
    0
  );
  const total = Math.max(subtotal - toNumber(order.discount), 0);

  const buildPayload = () => ({
    ...order,
    checklist: serializeChecklist(checklist),
    technicianId: order.technicianId || null,
    discount: toNumber(order.discount),
    warrantyDays: parseInt(order.warrantyDays, 10) || 0,
    deliveryForecast: order.deliveryForecast || null,
    items: items
      .filter((item) => item.description && item.description.trim())
      .map((item) => ({
        productId: item.productId || null,
        description: item.description.trim(),
        type: item.type || "servico",
        quantity: toNumber(item.quantity) || 1,
        unitPrice: toNumber(item.unitPrice),
      })),
  });

  const persist = async () => {
    const payload = buildPayload();

    if (savedId) {
      const { data } = await api.put(`/service-orders/${savedId}`, payload);
      return data;
    }

    const { data } = await api.post("/service-orders", payload);
    return data;
  };

  const handleSave = async () => {
    if (!order.customerName || !order.customerName.trim()) {
      toast.error("Informe o nome do cliente.");
      return;
    }

    setSaving(true);
    try {
      const data = await persist();
      setSavedId(data.id);
      setSavedNumber(data.number);
      setSavedStatus(data.status);
      toast.success(
        `Ordem de serviço nº ${String(data.number).padStart(4, "0")} salva.`
      );
      if (onSaved) onSaved(data);
      onClose();
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  // Salva antes de gerar/enviar: o PDF sai do que está no banco, então o
  // usuário nunca recebe um PDF diferente do que está vendo na tela.
  const copiarLink = async () => {
    const url = `${window.location.origin}/os/${order.publicToken}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copiado. O cliente acompanha a O.S. por ele.");
    } catch {
      // Navegador sem permissao de area de transferencia (ou http): mostrar o
      // link e melhor do que uma falha silenciosa.
      window.prompt("Copie o link:", url);
    }
  };

  const handlePdf = async () => {
    setSaving(true);
    try {
      const data = await persist();
      setSavedId(data.id);
      setSavedNumber(data.number);
      setSavedStatus(data.status);
      if (onSaved) onSaved(data);
      await openServiceOrderPdf(data.id, data.number);
    } catch (err) {
      toastError(err);
    } finally {
      setSaving(false);
    }
  };

  const handleSend = async () => {
    setSending(true);
    try {
      const data = await persist();
      setSavedId(data.id);
      setSavedNumber(data.number);
      setSavedStatus(data.status);
      if (onSaved) onSaved(data);
      await api.post(`/service-orders/${data.id}/send`, {});
      toast.success("Ordem de serviço enviada ao cliente.");
    } catch (err) {
      toastError(err);
    } finally {
      setSending(false);
    }
  };

  // Só uma O.S. já salva dispara aviso, e só quando o status muda de fato.
  const willNotifyCustomer =
    !!savedId &&
    order.status !== savedStatus &&
    notifiedStatuses.includes(order.status);

  const field = (label, key, extra = {}) => (
    <TextField
      label={label}
      value={order[key] === null || order[key] === undefined ? "" : order[key]}
      onChange={handleChange(key)}
      variant="outlined"
      margin="dense"
      fullWidth
      {...extra}
    />
  );

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth scroll="paper">
      <DialogTitle>
        {savedNumber
          ? `Ordem de Serviço nº ${String(savedNumber).padStart(4, "0")}`
          : "Nova Ordem de Serviço"}
      </DialogTitle>

      <DialogContent dividers>
        {loading ? (
          <div style={{ textAlign: "center", padding: 32 }}>
            <CircularProgress />
          </div>
        ) : (
          <>
            <Grid container spacing={1}>
              <Grid item xs={12} sm={6}>
                {field("Situação", "status", {
                  select: true,
                  helperText: willNotifyCustomer
                    ? "Ao salvar, o cliente será avisado por WhatsApp."
                    : undefined,
                  children: SERVICE_ORDER_STATUSES.map((status) => (
                    <MenuItem key={status} value={status}>
                      {statusLabel(status)}
                    </MenuItem>
                  )),
                })}
              </Grid>
              <Grid item xs={12} sm={6}>
                {field("Previsão de entrega", "deliveryForecast", {
                  type: "date",
                  InputLabelProps: { shrink: true },
                })}
              </Grid>
            </Grid>

            <Typography className={classes.sectionTitle}>Cliente</Typography>
            <Grid container spacing={1}>
              <Grid item xs={12} sm={6}>
                {field("Nome *", "customerName")}
              </Grid>
              <Grid item xs={12} sm={6}>
                {field("Telefone", "customerPhone")}
              </Grid>
              <Grid item xs={12} sm={4}>
                {field("CPF / CNPJ", "customerDocument")}
              </Grid>
              <Grid item xs={12} sm={8}>
                {field("Endereço", "address")}
              </Grid>
            </Grid>

            <Typography className={classes.sectionTitle}>
              Equipamento
            </Typography>
            <Grid container spacing={1}>
              <Grid item xs={12} sm={4}>
                {field("Tipo de equipamento", "equipmentType")}
              </Grid>
              <Grid item xs={12} sm={4}>
                {field("Marca", "brand")}
              </Grid>
              <Grid item xs={12} sm={4}>
                {field("Modelo", "model")}
              </Grid>
              <Grid item xs={12} sm={6}>
                {field("Nº de série / IMEI", "serialNumber")}
              </Grid>
              <Grid item xs={12} sm={6}>
                {field("Senha do aparelho", "devicePassword")}
              </Grid>
              <Grid item xs={12} sm={6}>
                {field("Acessórios entregues", "accessories", {
                  multiline: true,
                  minRows: 2,
                })}
              </Grid>
              <Grid item xs={12} sm={6}>
                {field("Estado de conservação", "condition", {
                  multiline: true,
                  minRows: 2,
                })}
              </Grid>
            </Grid>

            {/*
              Checklist de entrada: texto livre descreve o que o atendente
              lembrou de escrever; passar item a item obriga a conferir. É o
              que responde "meu celular não estava riscado" na entrega, e vai
              impresso no PDF junto da assinatura.
            */}
            <Typography className={classes.sectionTitle}>
              Estado do aparelho na entrada
            </Typography>
            <Grid container spacing={1}>
              {CHECKLIST_ITENS.map((item) => (
                <Grid item xs={6} sm={4} key={item.key}>
                  <TextField
                    select
                    label={item.label}
                    value={checklist[item.key] || ""}
                    onChange={(e) =>
                      setChecklist((atual) => ({
                        ...atual,
                        [item.key]: e.target.value,
                      }))
                    }
                    variant="outlined"
                    margin="dense"
                    fullWidth
                  >
                    {ESTADOS.map((estado) => (
                      <MenuItem key={estado.value} value={estado.value}>
                        {estado.label}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>
              ))}
            </Grid>

            <Typography className={classes.sectionTitle}>Serviço</Typography>
            <Grid container spacing={1}>
              <Grid item xs={12} sm={6}>
                <TextField
                  select
                  label="Técnico responsável"
                  value={order.technicianId || ""}
                  onChange={handleChange("technicianId")}
                  variant="outlined"
                  margin="dense"
                  fullWidth
                  helperText="quem está com o aparelho na bancada"
                >
                  <MenuItem value="">—</MenuItem>
                  {tecnicos.map((t) => (
                    <MenuItem key={t.id} value={t.id}>
                      {t.name}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
            </Grid>
            <Grid container spacing={1}>
              <Grid item xs={12}>
                {field("Problema relatado pelo cliente", "reportedIssue", {
                  multiline: true,
                  minRows: 2,
                })}
              </Grid>
              <Grid item xs={12} sm={6}>
                {field("Laudo técnico / avaliação", "diagnosis", {
                  multiline: true,
                  minRows: 2,
                })}
              </Grid>
              <Grid item xs={12} sm={6}>
                {field("Serviço executado", "solution", {
                  multiline: true,
                  minRows: 2,
                })}
              </Grid>
              <Grid item xs={12}>
                {field("Observações internas (não saem no PDF)", "internalNotes", {
                  multiline: true,
                  minRows: 2,
                })}
              </Grid>
            </Grid>

            <Typography className={classes.sectionTitle}>Orçamento</Typography>

            {items.map((item, index) => (
              // eslint-disable-next-line react/no-array-index-key
              <div className={classes.itemRow} key={index}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <ProductPicker
                    value={item.productId}
                    description={item.description}
                    onType={(texto) => {
                      // Digitar por cima DESFAZ o vínculo: o item passou a ser
                      // outra coisa, e manter o productId daria baixa numa peça
                      // que ninguém escolheu.
                      handleItemChange(index, "description", texto);
                      if (item.productId) handleItemChange(index, "productId", null);
                    }}
                    onPick={(produto) => handlePickProduct(index, produto)}
                  />
                </div>
                <TextField
                  label="Tipo"
                  select
                  value={item.type}
                  onChange={(e) =>
                    handleItemChange(index, "type", e.target.value)
                  }
                  variant="outlined"
                  margin="dense"
                  style={{ width: 110 }}
                >
                  <MenuItem value="servico">Serviço</MenuItem>
                  <MenuItem value="peca">Peça</MenuItem>
                </TextField>
                <TextField
                  label="Qtd"
                  type="number"
                  value={item.quantity}
                  onChange={(e) =>
                    handleItemChange(index, "quantity", e.target.value)
                  }
                  variant="outlined"
                  margin="dense"
                  style={{ width: 80 }}
                />
                <TextField
                  label="Valor unit."
                  type="number"
                  value={item.unitPrice}
                  onChange={(e) =>
                    handleItemChange(index, "unitPrice", e.target.value)
                  }
                  variant="outlined"
                  margin="dense"
                  style={{ width: 120 }}
                />
                <div style={{ width: 110, paddingTop: 16, textAlign: "right" }}>
                  {formatMoney(
                    toNumber(item.quantity) * toNumber(item.unitPrice)
                  )}
                </div>
                <IconButton aria-label="Remover item"
                  size="small"
                  onClick={() => handleRemoveItem(index)}
                  style={{ marginTop: 10 }}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </div>
            ))}

            <Button
              size="small"
              startIcon={<AddIcon />}
              onClick={handleAddItem}
              color="primary"
            >
              Adicionar item
            </Button>

            <Grid container spacing={1} style={{ marginTop: 8 }}>
              <Grid item xs={12} sm={4}>
                {field("Desconto (R$)", "discount", { type: "number" })}
              </Grid>
              <Grid item xs={12} sm={4}>
                {field("Forma de pagamento", "paymentMethod")}
              </Grid>
              <Grid item xs={12} sm={4}>
                {field("Garantia (dias)", "warrantyDays", { type: "number" })}
              </Grid>
            </Grid>

            <div className={classes.totals}>
              <Typography variant="body2">
                Subtotal: {formatMoney(subtotal)}
              </Typography>
              {toNumber(order.discount) > 0 && (
                <Typography variant="body2">
                  Desconto: - {formatMoney(order.discount)}
                </Typography>
              )}
              <Typography className={classes.total}>
                Total: {formatMoney(total)}
              </Typography>
            </div>
          </>
        )}
      </DialogContent>

      <DialogActions>
        <Button
          onClick={handlePdf}
          disabled={saving || sending || loading}
          startIcon={<PictureAsPdfIcon />}
        >
          Gerar PDF
        </Button>
        {/*
          O link publico e o mesmo que vai na mensagem automatica ({{link}}).
          Copiar aqui serve para quem quer mandar a mao — por outro canal, ou
          de novo.
        */}
        {!!order.publicToken && (
          <Button
            onClick={copiarLink}
            disabled={loading}
            startIcon={<LinkOutlinedIcon />}
          >
            Copiar link do cliente
          </Button>
        )}
        <Button
          onClick={handleSend}
          disabled={saving || sending || loading}
          startIcon={
            sending ? <CircularProgress size={16} /> : <SendIcon />
          }
        >
          Enviar ao cliente
        </Button>
        <div style={{ flex: 1 }} />
        <Button onClick={onClose} disabled={saving || sending} color="secondary">
          Cancelar
        </Button>
        <Button
          onClick={handleSave}
          disabled={saving || sending || loading}
          color="primary"
          variant="contained"
        >
          {saving ? <CircularProgress size={20} /> : "Salvar"}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ServiceOrderModal;
