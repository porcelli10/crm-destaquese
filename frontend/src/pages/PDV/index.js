import React, { useState, useEffect, useCallback, useContext, useRef } from "react";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import Paper from "@material-ui/core/Paper";
import Grid from "@material-ui/core/Grid";
import Button from "@material-ui/core/Button";
import IconButton from "@material-ui/core/IconButton";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import Divider from "@material-ui/core/Divider";
import MenuItem from "@material-ui/core/MenuItem";
import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import Chip from "@material-ui/core/Chip";
import InputAdornment from "@material-ui/core/InputAdornment";
import CircularProgress from "@material-ui/core/CircularProgress";
import Tooltip from "@material-ui/core/Tooltip";

import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import AddIcon from "@material-ui/icons/Add";
import RemoveIcon from "@material-ui/icons/Remove";
import SearchIcon from "@material-ui/icons/Search";
import ShoppingCartIcon from "@material-ui/icons/ShoppingCart";
import CheckIcon from "@material-ui/icons/Check";
import HistoryIcon from "@material-ui/icons/History";
import CancelIcon from "@material-ui/icons/Cancel";
import PersonIcon from "@material-ui/icons/Person";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import Title from "../../components/Title";
import EmptyState from "../../components/EmptyState";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import ConfirmationModal from "../../components/ConfirmationModal";
import ContatoPicker from "../../components/ContatoPicker";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";
import { formatMoney, toNumber } from "../../helpers/products";

const METODOS = [
  { value: "dinheiro", label: "Dinheiro" },
  { value: "pix", label: "PIX" },
  { value: "cartao_debito", label: "Cartão Débito" },
  { value: "cartao_credito", label: "Cartão Crédito" },
  { value: "fiado", label: "Fiado" },
  { value: "outros", label: "Outros" },
];

const useStyles = makeStyles((theme) => ({
  root: {
    display: "flex",
    flexDirection: "column",
    height: "calc(100vh - 64px)",
    overflow: "hidden",
  },
  resumoDia: {
    display: "flex",
    gap: theme.spacing(1.5),
    padding: theme.spacing(1, 0, 0.5),
    flexWrap: "wrap",
  },
  resumoCard: {
    background: theme.palette.background.paper,
    border: `1px solid ${theme.palette.divider}`,
    borderRadius: 8,
    padding: theme.spacing(0.75, 1.5),
    minWidth: 110,
  },
  resumoLabel: {
    fontSize: "0.6875rem",
    color: theme.palette.text.secondary,
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },
  resumoValor: {
    fontSize: "1rem",
    fontWeight: 700,
    color: theme.palette.primary.main,
    fontVariantNumeric: "tabular-nums",
  },
  grid: {
    flex: 1,
    overflow: "hidden",
  },
  painel: {
    height: "100%",
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    padding: theme.spacing(1.5),
  },
  busca: {
    marginBottom: theme.spacing(0.75),
  },
  clienteRow: {
    marginBottom: theme.spacing(0.75),
  },
  listaProdutos: {
    flex: 1,
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  produtoCard: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: theme.spacing(1, 1.5),
    marginBottom: theme.spacing(0.5),
    cursor: "pointer",
    borderRadius: 6,
    border: `1px solid ${theme.palette.divider}`,
    transition: "background 0.1s",
    "&:hover": {
      background: theme.palette.action.hover,
    },
  },
  produtoNome: {
    fontWeight: 500,
    fontSize: "0.875rem",
    lineHeight: 1.3,
  },
  produtoDetalhe: {
    fontSize: "0.6875rem",
    color: theme.palette.text.secondary,
  },
  produtoPreco: {
    fontWeight: 700,
    fontSize: "0.9375rem",
    color: theme.palette.primary.main,
    whiteSpace: "nowrap",
    marginLeft: theme.spacing(1),
  },
  semEstoque: {
    opacity: 0.45,
    cursor: "not-allowed",
  },
  carrinho: {
    flex: 1,
    overflowY: "auto",
    ...theme.scrollbarStyles,
    marginBottom: theme.spacing(1),
  },
  itemCarrinho: {
    display: "flex",
    alignItems: "flex-start",
    gap: theme.spacing(0.5),
    padding: theme.spacing(0.75, 0),
    borderBottom: `1px solid ${theme.palette.divider}`,
  },
  itemNome: {
    flex: 1,
    fontSize: "0.8125rem",
    fontWeight: 500,
    lineHeight: 1.3,
    paddingTop: 4,
  },
  itemControles: {
    display: "flex",
    alignItems: "center",
    gap: 2,
  },
  qtdDisplay: {
    minWidth: 28,
    textAlign: "center",
    fontSize: "0.875rem",
    fontWeight: 700,
  },
  itemPreco: {
    fontSize: "0.8125rem",
    fontWeight: 700,
    whiteSpace: "nowrap",
    paddingTop: 4,
    minWidth: 70,
    textAlign: "right",
  },
  totaisBox: {
    marginTop: theme.spacing(1),
    padding: theme.spacing(1, 0),
  },
  totalLinha: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
    fontSize: "0.875rem",
  },
  totalFinal: {
    fontWeight: 700,
    fontSize: "1.25rem",
    color: theme.palette.primary.main,
  },
  btnConfirmar: {
    marginTop: theme.spacing(1),
    height: 48,
    fontSize: "1rem",
    fontWeight: 700,
  },
  secao: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.palette.primary.main,
    borderBottom: `1px solid ${theme.palette.primary.main}`,
    paddingBottom: 4,
    marginBottom: theme.spacing(1),
  },
  pagamentoLinha: {
    display: "flex",
    gap: theme.spacing(1),
    alignItems: "flex-start",
    marginBottom: theme.spacing(0.5),
  },
  pagtotais: {
    textAlign: "right",
    marginTop: theme.spacing(1),
    fontVariantNumeric: "tabular-nums",
  },
  troco: {
    color: theme.palette.success?.main || "green",
    fontWeight: 700,
  },
  trocoNeg: {
    color: theme.palette.error.main,
    fontWeight: 700,
  },
  chipStatus: {
    fontSize: "0.6875rem",
    height: 20,
  },
  clienteChip: {
    maxWidth: "100%",
    marginBottom: theme.spacing(0.5),
  },
}));

const itemTotal = (item) => {
  const qty = toNumber(item.quantity);
  const price = toNumber(item.unitPrice);
  const disc = toNumber(item.discount);
  return qty * price - qty * disc;
};

const PDV = () => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);

  // ── Busca de produtos ──
  const [busca, setBusca] = useState("");
  const [produtos, setProdutos] = useState([]);
  const [buscando, setBuscando] = useState(false);
  const buscaTimer = useRef(null);
  const buscaRef = useRef(null);

  // ── Carrinho ──
  const [itens, setItens] = useState([]);
  const [desconto, setDesconto] = useState("");
  const [pagamentos, setPagamentos] = useState([{ method: "dinheiro", amount: "" }]);
  const [contato, setContato] = useState(null);

  // ── Modais ──
  const [pagamentoOpen, setPagamentoOpen] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [historicoOpen, setHistoricoOpen] = useState(false);
  const [estornando, setEstornando] = useState(null);

  // ── Histórico ──
  const [vendas, setVendas] = useState([]);
  const [loadingHistorico, setLoadingHistorico] = useState(false);

  // ── Relatório do dia ──
  const [resumoDia, setResumoDia] = useState(null);

  // ── Busca de produtos ──
  const buscarProdutos = useCallback(async (termo) => {
    if (!termo || termo.trim().length < 2) {
      setProdutos([]);
      return;
    }
    setBuscando(true);
    try {
      const { data } = await api.get("/products", {
        params: { searchParam: termo, pageNumber: 1, pageSize: 20 },
      });
      setProdutos(data.products || data || []);
    } catch (err) {
      toastError(err);
    } finally {
      setBuscando(false);
    }
  }, []);

  useEffect(() => {
    clearTimeout(buscaTimer.current);
    buscaTimer.current = setTimeout(() => buscarProdutos(busca), 300);
    return () => clearTimeout(buscaTimer.current);
  }, [busca, buscarProdutos]);

  // ── Relatório do dia — carrega ao abrir ──
  const carregarResumoDia = useCallback(async () => {
    try {
      const hoje = new Date().toISOString().slice(0, 10);
      const { data } = await api.get("/sales", {
        params: { status: "fechada", dataInicio: hoje, dataFim: hoje },
      });
      const vendasHoje = (data.sales || []).filter((v) => {
        const d = (v.closedAt || v.createdAt || "").slice(0, 10);
        return d === hoje;
      });
      const total = vendasHoje.reduce((s, v) => s + toNumber(v.totalValue), 0);
      const porMetodo = {};
      vendasHoje.forEach((v) => {
        (v.payments || []).forEach((p) => {
          porMetodo[p.method] = (porMetodo[p.method] || 0) + toNumber(p.amount);
        });
      });
      setResumoDia({ total, quantidade: vendasHoje.length, porMetodo });
    } catch {
      // silencioso — o resumo é informativo
    }
  }, []);

  useEffect(() => {
    carregarResumoDia();
  }, [carregarResumoDia]);

  // ── Enter no campo de busca: adiciona produto se houver apenas um ──
  const handleBuscaKeyDown = (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    clearTimeout(buscaTimer.current);

    // Busca exata por código de barras/SKU primeiro
    const exato = produtos.find(
      (p) =>
        p.barcode === busca.trim() ||
        p.sku === busca.trim()
    );
    const alvo = exato || (produtos.length === 1 ? produtos[0] : null);

    if (!alvo) {
      // Disparar a busca imediatamente se ainda não chegou
      buscarProdutos(busca);
      return;
    }

    const semEstoque =
      alvo.type !== "servico" &&
      alvo.tracksStock !== false &&
      toNumber(alvo.stock) <= 0;

    if (semEstoque) {
      toast.warning(`"${alvo.name}" sem estoque.`);
      return;
    }

    adicionarItem(alvo);
    setBusca("");
    setProdutos([]);
  };

  // ── Manipulação do carrinho ──
  const adicionarItem = (produto) => {
    setItens((prev) => {
      const idx = prev.findIndex((i) => i.productId === produto.id);
      if (idx >= 0) {
        const novo = [...prev];
        novo[idx] = { ...novo[idx], quantity: toNumber(novo[idx].quantity) + 1 };
        return novo;
      }
      return [
        ...prev,
        {
          productId: produto.id,
          nome: produto.name,
          unitPrice: toNumber(produto.salePrice),
          quantity: 1,
          discount: 0,
        },
      ];
    });
  };

  const alterarQtd = (idx, delta) => {
    setItens((prev) => {
      const novo = [...prev];
      const novaQtd = toNumber(novo[idx].quantity) + delta;
      if (novaQtd <= 0) {
        novo.splice(idx, 1);
      } else {
        novo[idx] = { ...novo[idx], quantity: novaQtd };
      }
      return novo;
    });
  };

  const removerItem = (idx) => {
    setItens((prev) => prev.filter((_, i) => i !== idx));
  };

  const alterarPreco = (idx, valor) => {
    setItens((prev) => {
      const novo = [...prev];
      novo[idx] = { ...novo[idx], unitPrice: valor };
      return novo;
    });
  };

  const alterarDescItem = (idx, valor) => {
    setItens((prev) => {
      const novo = [...prev];
      novo[idx] = { ...novo[idx], discount: valor };
      return novo;
    });
  };

  // ── Totais ──
  const subtotal = itens.reduce((s, i) => s + itemTotal(i), 0);
  const descontoGlobal = toNumber(desconto);
  const totalFinal = Math.max(0, subtotal - descontoGlobal);

  // ── Pagamentos ──
  const totalPago = pagamentos.reduce((s, p) => s + toNumber(p.amount), 0);
  const troco = totalPago - totalFinal;

  const addPagamento = () => {
    setPagamentos((prev) => [...prev, { method: "dinheiro", amount: "" }]);
  };

  const removePagamento = (idx) => {
    setPagamentos((prev) => prev.filter((_, i) => i !== idx));
  };

  const alterarPagamento = (idx, field, valor) => {
    setPagamentos((prev) => {
      const novo = [...prev];
      novo[idx] = { ...novo[idx], [field]: valor };
      return novo;
    });
  };

  const preencherTotalPendente = (idx) => {
    const pago = pagamentos.reduce(
      (s, p, i) => (i !== idx ? s + toNumber(p.amount) : s),
      0
    );
    const pendente = Math.max(0, totalFinal - pago);
    alterarPagamento(idx, "amount", pendente.toFixed(2));
  };

  // ── Confirmar venda ──
  const confirmarVenda = async () => {
    if (!itens.length) { toast.warning("Adicione pelo menos um item ao carrinho."); return; }
    const pagsValidos = pagamentos.filter((p) => p.method && toNumber(p.amount) > 0);
    if (!pagsValidos.length) { toast.warning("Informe pelo menos uma forma de pagamento."); return; }
    if (troco < -0.005) { toast.warning("O valor pago é menor que o total da venda."); return; }

    setConfirmando(true);
    try {
      const { data: venda } = await api.post("/sales", {
        contactId: contato?.id || null,
        items: itens.map((i) => ({
          productId: i.productId,
          quantity: toNumber(i.quantity),
          unitPrice: toNumber(i.unitPrice),
          discount: toNumber(i.discount),
        })),
        payments: pagsValidos.map((p) => ({
          method: p.method,
          amount: toNumber(p.amount),
        })),
        discount: descontoGlobal,
      });

      await api.post(`/sales/${venda.id}/close`);

      toast.success("Venda registrada com sucesso!");
      limparCarrinho();
      carregarResumoDia();
    } catch (err) {
      toastError(err);
    } finally {
      setConfirmando(false);
      setPagamentoOpen(false);
    }
  };

  const limparCarrinho = () => {
    setItens([]);
    setDesconto("");
    setPagamentos([{ method: "dinheiro", amount: "" }]);
    setBusca("");
    setProdutos([]);
    setContato(null);
    if (buscaRef.current) buscaRef.current.focus();
  };

  // ── Histórico ──
  const abrirHistorico = async () => {
    setHistoricoOpen(true);
    setLoadingHistorico(true);
    try {
      const { data } = await api.get("/sales");
      setVendas(data.sales || []);
    } catch (err) {
      toastError(err);
    } finally {
      setLoadingHistorico(false);
    }
  };

  const abrirPagamento = () => {
    if (!itens.length) { toast.warning("Adicione pelo menos um item ao carrinho."); return; }
    setPagamentos([{ method: "dinheiro", amount: totalFinal.toFixed(2) }]);
    setPagamentoOpen(true);
  };

  // ── Estorno ──
  const confirmarEstorno = async (venda) => {
    try {
      await api.post(`/sales/${venda.id}/cancel`);
      toast.success(`Venda #${venda.id} estornada. Estoque devolvido.`);
      setVendas((prev) =>
        prev.map((v) => (v.id === venda.id ? { ...v, status: "cancelada" } : v))
      );
      carregarResumoDia();
    } catch (err) {
      toastError(err);
    }
    setEstornando(null);
  };

  const statusChip = (status) => {
    const map = {
      fechada: { label: "Fechada", color: "primary" },
      rascunho: { label: "Rascunho", color: "default" },
      cancelada: { label: "Cancelada", color: "secondary" },
    };
    const cfg = map[status] || { label: status, color: "default" };
    return <Chip size="small" label={cfg.label} color={cfg.color} className={classes.chipStatus} />;
  };

  return (
    <MainContainer>
      <MainHeader>
        <Title>PDV — Ponto de Venda</Title>
        <MainHeaderButtonsWrapper>
          <Button variant="outlined" size="small" startIcon={<HistoryIcon />} onClick={abrirHistorico}>
            Histórico
          </Button>
          <Button
            variant="outlined"
            size="small"
            color="secondary"
            onClick={limparCarrinho}
            disabled={!itens.length && !busca && !contato}
          >
            Limpar
          </Button>
        </MainHeaderButtonsWrapper>
      </MainHeader>

      {/* ── Resumo do dia ── */}
      {resumoDia && (
        <div className={classes.resumoDia}>
          <div className={classes.resumoCard}>
            <div className={classes.resumoLabel}>Vendas hoje</div>
            <div className={classes.resumoValor}>{resumoDia.quantidade}</div>
          </div>
          <div className={classes.resumoCard}>
            <div className={classes.resumoLabel}>Total do dia</div>
            <div className={classes.resumoValor}>{formatMoney(resumoDia.total)}</div>
          </div>
          {Object.entries(resumoDia.porMetodo).map(([method, valor]) => (
            <div key={method} className={classes.resumoCard}>
              <div className={classes.resumoLabel}>
                {METODOS.find((m) => m.value === method)?.label || method}
              </div>
              <div className={classes.resumoValor}>{formatMoney(valor)}</div>
            </div>
          ))}
        </div>
      )}

      <div className={classes.root}>
        <Grid container className={classes.grid} spacing={1} style={{ margin: 0, width: "100%" }}>

          {/* ── Painel esquerdo: busca + lista de produtos ── */}
          <Grid item xs={12} md={7} style={{ height: "100%" }}>
            <Paper className={classes.painel} variant="outlined">
              <Typography className={classes.secao}>Produtos</Typography>

              <TextField
                className={classes.busca}
                variant="outlined"
                size="small"
                placeholder="Buscar por nome, SKU ou código de barras… (Enter adiciona)"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                onKeyDown={handleBuscaKeyDown}
                autoFocus
                inputRef={buscaRef}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      {buscando ? <CircularProgress size={16} /> : <SearchIcon fontSize="small" />}
                    </InputAdornment>
                  ),
                }}
              />

              <div className={classes.listaProdutos}>
                {!busca && <EmptyState icon={<SearchIcon />} title="Digite para buscar produtos" />}
                {busca && !buscando && !produtos.length && <EmptyState title="Nenhum produto encontrado" />}
                {produtos.map((produto) => {
                  const semEstoque =
                    produto.type !== "servico" &&
                    produto.tracksStock !== false &&
                    toNumber(produto.stock) <= 0;
                  return (
                    <div
                      key={produto.id}
                      className={`${classes.produtoCard} ${semEstoque ? classes.semEstoque : ""}`}
                      onClick={() => !semEstoque && adicionarItem(produto)}
                    >
                      <div>
                        <div className={classes.produtoNome}>{produto.name}</div>
                        <div className={classes.produtoDetalhe}>
                          {produto.sku && `SKU: ${produto.sku} · `}
                          {produto.type !== "servico"
                            ? `Estoque: ${toNumber(produto.stock)} ${produto.unit || "UN"}`
                            : "Serviço"}
                        </div>
                      </div>
                      <div className={classes.produtoPreco}>{formatMoney(produto.salePrice)}</div>
                    </div>
                  );
                })}
              </div>
            </Paper>
          </Grid>

          {/* ── Painel direito: carrinho + totais ── */}
          <Grid item xs={12} md={5} style={{ height: "100%" }}>
            <Paper className={classes.painel} variant="outlined">
              <Typography className={classes.secao}>
                Carrinho {itens.length > 0 && `(${itens.length})`}
              </Typography>

              {/* ── Cliente ── */}
              <div className={classes.clienteRow}>
                {contato ? (
                  <Chip
                    icon={<PersonIcon />}
                    label={`${contato.name} · ${contato.number}`}
                    onDelete={() => setContato(null)}
                    size="small"
                    className={classes.clienteChip}
                  />
                ) : (
                  <ContatoPicker label="Cliente (opcional)" onPick={setContato} />
                )}
              </div>

              {!itens.length ? (
                <EmptyState icon={<ShoppingCartIcon />} title="Nenhum item no carrinho" />
              ) : (
                <div className={classes.carrinho}>
                  {itens.map((item, idx) => (
                    <div key={`${item.productId}-${idx}`} className={classes.itemCarrinho}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className={classes.itemNome}>{item.nome}</div>
                        <div style={{ display: "flex", gap: 6, marginTop: 2, flexWrap: "wrap" }}>
                          <TextField
                            size="small"
                            label="Preço"
                            type="number"
                            value={item.unitPrice}
                            onChange={(e) => alterarPreco(idx, e.target.value)}
                            style={{ width: 90 }}
                            inputProps={{ min: 0, step: 0.01 }}
                            InputProps={{ startAdornment: <InputAdornment position="start">R$</InputAdornment> }}
                          />
                          <TextField
                            size="small"
                            label="Desc./un."
                            type="number"
                            value={item.discount}
                            onChange={(e) => alterarDescItem(idx, e.target.value)}
                            style={{ width: 90 }}
                            inputProps={{ min: 0, step: 0.01 }}
                            InputProps={{ startAdornment: <InputAdornment position="start">R$</InputAdornment> }}
                          />
                        </div>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
                        <div className={classes.itemControles}>
                          <IconButton size="small" onClick={() => alterarQtd(idx, -1)}><RemoveIcon fontSize="small" /></IconButton>
                          <span className={classes.qtdDisplay}>{item.quantity}</span>
                          <IconButton size="small" onClick={() => alterarQtd(idx, 1)}><AddIcon fontSize="small" /></IconButton>
                          <IconButton size="small" onClick={() => removerItem(idx)}><DeleteOutlineIcon fontSize="small" /></IconButton>
                        </div>
                        <div className={classes.itemPreco}>{formatMoney(itemTotal(item))}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <Divider />

              <div className={classes.totaisBox}>
                <div className={classes.totalLinha}>
                  <span>Subtotal</span>
                  <span>{formatMoney(subtotal)}</span>
                </div>
                <div className={classes.totalLinha}>
                  <span>Desconto geral (R$)</span>
                  <TextField
                    size="small"
                    type="number"
                    value={desconto}
                    onChange={(e) => setDesconto(e.target.value)}
                    style={{ width: 110 }}
                    inputProps={{ min: 0, step: 0.01 }}
                    InputProps={{ startAdornment: <InputAdornment position="start">R$</InputAdornment> }}
                  />
                </div>
                <Divider style={{ margin: "6px 0" }} />
                <div className={`${classes.totalLinha} ${classes.totalFinal}`}>
                  <span>Total</span>
                  <span>{formatMoney(totalFinal)}</span>
                </div>
              </div>

              <Button
                variant="contained"
                color="primary"
                fullWidth
                className={classes.btnConfirmar}
                startIcon={<ShoppingCartIcon />}
                onClick={abrirPagamento}
                disabled={!itens.length}
              >
                Ir para pagamento
              </Button>
            </Paper>
          </Grid>
        </Grid>
      </div>

      {/* ── Modal de pagamento ── */}
      <Dialog open={pagamentoOpen} onClose={() => !confirmando && setPagamentoOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Finalizar venda</DialogTitle>
        <DialogContent>
          <Typography className={classes.secao}>Formas de pagamento</Typography>

          {pagamentos.map((pag, idx) => (
            <div key={idx} className={classes.pagamentoLinha}>
              <TextField
                select
                label="Método"
                size="small"
                value={pag.method}
                onChange={(e) => alterarPagamento(idx, "method", e.target.value)}
                style={{ minWidth: 160 }}
              >
                {METODOS.map((m) => (
                  <MenuItem key={m.value} value={m.value}>{m.label}</MenuItem>
                ))}
              </TextField>
              <TextField
                label="Valor"
                size="small"
                type="number"
                value={pag.amount}
                onChange={(e) => alterarPagamento(idx, "amount", e.target.value)}
                onFocus={() => !toNumber(pag.amount) && preencherTotalPendente(idx)}
                style={{ flex: 1 }}
                inputProps={{ min: 0, step: 0.01 }}
                InputProps={{ startAdornment: <InputAdornment position="start">R$</InputAdornment> }}
              />
              {pagamentos.length > 1 && (
                <IconButton size="small" onClick={() => removePagamento(idx)}>
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              )}
            </div>
          ))}

          <Button size="small" startIcon={<AddIcon />} onClick={addPagamento} style={{ marginTop: 4 }}>
            Adicionar forma de pagamento
          </Button>

          <div className={classes.pagtotais}>
            <div className={classes.totalLinha} style={{ justifyContent: "flex-end", gap: 24 }}>
              <span>Total da venda:</span>
              <span style={{ fontWeight: 700 }}>{formatMoney(totalFinal)}</span>
            </div>
            <div className={classes.totalLinha} style={{ justifyContent: "flex-end", gap: 24 }}>
              <span>Total pago:</span>
              <span style={{ fontWeight: 700 }}>{formatMoney(totalPago)}</span>
            </div>
            {totalPago > 0 && (
              <div
                className={`${classes.totalLinha} ${troco >= 0 ? classes.troco : classes.trocoNeg}`}
                style={{ justifyContent: "flex-end", gap: 24 }}
              >
                <span>{troco >= 0 ? "Troco:" : "Faltando:"}</span>
                <span>{formatMoney(Math.abs(troco))}</span>
              </div>
            )}
          </div>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPagamentoOpen(false)} disabled={confirmando}>Cancelar</Button>
          <Button
            variant="contained"
            color="primary"
            startIcon={confirmando ? <CircularProgress size={16} color="inherit" /> : <CheckIcon />}
            onClick={confirmarVenda}
            disabled={confirmando || troco < -0.005}
          >
            {confirmando ? "Registrando..." : "Confirmar venda"}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ── Modal histórico ── */}
      <Dialog open={historicoOpen} onClose={() => setHistoricoOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle>Histórico de vendas</DialogTitle>
        <DialogContent>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>#</TableCell>
                <TableCell>Data</TableCell>
                <TableCell>Cliente</TableCell>
                <TableCell>Itens</TableCell>
                <TableCell>Total</TableCell>
                <TableCell>Pagamentos</TableCell>
                <TableCell>Status</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {loadingHistorico ? (
                <TableRowSkeleton columns={8} />
              ) : !vendas.length ? (
                <TableRow>
                  <TableCell colSpan={8} align="center">Nenhuma venda registrada</TableCell>
                </TableRow>
              ) : (
                vendas.map((venda) => (
                  <TableRow key={venda.id} hover>
                    <TableCell>{venda.id}</TableCell>
                    <TableCell>
                      {new Date(venda.closedAt || venda.createdAt).toLocaleString("pt-BR")}
                    </TableCell>
                    <TableCell>{venda.contact?.name || "—"}</TableCell>
                    <TableCell>{(venda.items || []).length} item(s)</TableCell>
                    <TableCell>{formatMoney(venda.totalValue)}</TableCell>
                    <TableCell>
                      {(venda.payments || [])
                        .map((p) => `${METODOS.find((m) => m.value === p.method)?.label || p.method}: ${formatMoney(p.amount)}`)
                        .join(" | ")}
                    </TableCell>
                    <TableCell>{statusChip(venda.status)}</TableCell>
                    <TableCell padding="none">
                      {venda.status === "fechada" && (
                        <Tooltip title="Estornar venda">
                          <IconButton size="small" onClick={() => setEstornando(venda)}>
                            <CancelIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setHistoricoOpen(false)}>Fechar</Button>
        </DialogActions>
      </Dialog>

      {/* ── Confirmação de estorno ── */}
      <ConfirmationModal
        title={`Estornar venda #${estornando?.id}?`}
        open={!!estornando}
        onClose={() => setEstornando(null)}
        onConfirm={() => confirmarEstorno(estornando)}
      >
        O estoque será devolvido e os lançamentos financeiros em aberto serão removidos. Esta ação não pode ser desfeita.
      </ConfirmationModal>
    </MainContainer>
  );
};

export default PDV;
