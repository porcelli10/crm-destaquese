import React, { useContext, useEffect, useMemo, useState } from "react";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import Checkbox from "@material-ui/core/Checkbox";
import CircularProgress from "@material-ui/core/CircularProgress";
import Dialog from "@material-ui/core/Dialog";
import DialogActions from "@material-ui/core/DialogActions";
import DialogContent from "@material-ui/core/DialogContent";
import DialogTitle from "@material-ui/core/DialogTitle";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import IconButton from "@material-ui/core/IconButton";
import Tab from "@material-ui/core/Tab";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import Tabs from "@material-ui/core/Tabs";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";
import { formatMoney } from "../../helpers/finance";

const useStyles = makeStyles((theme) => ({
  campos: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))",
    gap: theme.spacing(1),
    marginTop: theme.spacing(1),
  },
  dica: {
    fontSize: 12,
    color: theme.palette.text.secondary,
  },
  conta: {
    marginTop: theme.spacing(2),
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 8,
  },
  ultima: {
    "& td": {
      fontWeight: 700,
      fontSize: "1rem",
      borderBottom: 0,
      backgroundColor: theme.palette.superficie2,
    },
  },
  positivo: { color: theme.palette.success?.main || "#159F5B" },
  negativo: { color: theme.palette.error.main },
}));

// O dia civil do BRASIL: o relógio da máquina pode estar em outro fuso, e
// `toISOString` é UTC — das 21h à meia-noite já seria amanhã.
const hojeNoBrasil = () =>
  new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
const mesDe = (dia) => dia.slice(0, 7);
const dataBR = (dia) => (dia ? dia.split("-").reverse().join("/") : "");

const numero = (v) => {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};
const centavos = (v) => Math.round(v * 100) / 100;

/**
 * Fechamento do caixa do dia (2026-11-03). O sistema sugere o que entrou e o
 * que saiu naquele dia (pelo Caixa); quem fecha confere e corrige. A conta é
 * refeita no servidor ao gravar — a da tela é só a prévia ao vivo.
 */
const FechamentoDeCaixaModal = ({ open, onClose }) => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);
  const admin = user?.profile === "admin";

  const [aba, setAba] = useState(0);
  const [dia, setDia] = useState(hojeNoBrasil());
  const [carregando, setCarregando] = useState(false);
  const [previa, setPrevia] = useState(null);
  const [form, setForm] = useState({
    entradas: "",
    cartao: "",
    impostoPct: "",
    taxaCartaoPct: "",
    despesas: "",
    notes: "",
  });
  const [salvarPadrao, setSalvarPadrao] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const [mes, setMes] = useState(mesDe(hojeNoBrasil()));
  const [historico, setHistorico] = useState(null);

  useEffect(() => {
    if (open) {
      setAba(0);
      setDia(hojeNoBrasil());
      setMes(mesDe(hojeNoBrasil()));
    }
  }, [open]);

  // Carrega o dia: o que o Caixa tem, os padrões e o fechamento já gravado.
  useEffect(() => {
    if (!open || !dia) return;
    let vivo = true;
    setCarregando(true);
    api
      .get("/finance/cash-closing", { params: { date: dia } })
      .then(({ data }) => {
        if (!vivo) return;
        setPrevia(data);
        const f = data.fechamento;
        // Dia já fechado: mostra o que foi gravado. Senão, a sugestão do Caixa.
        setForm({
          entradas: String(f ? f.entradas : data.movimento.entradas),
          cartao: String(f ? f.cartao : data.movimento.cartao),
          impostoPct: String(f ? f.impostoPct : data.padroes.impostoPct),
          taxaCartaoPct: String(f ? f.taxaCartaoPct : data.padroes.taxaCartaoPct),
          despesas: String(f ? f.despesas : data.movimento.despesas),
          notes: f?.notes || "",
        });
        setSalvarPadrao(false);
      })
      .catch((err) => vivo && toastError(err))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [open, dia]);

  const carregarHistorico = () => {
    setHistorico(null);
    api
      .get("/finance/cash-closings", { params: { month: mes } })
      .then(({ data }) => setHistorico(data))
      .catch((err) => {
        setHistorico({ fechamentos: [], total: null });
        toastError(err);
      });
  };

  useEffect(() => {
    if (open && aba === 1) carregarHistorico();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, aba, mes]);

  // A mesma conta do servidor (helpers/fechamentoDeCaixa), só para a prévia.
  const conta = useMemo(() => {
    const entradas = centavos(numero(form.entradas));
    const cartao = centavos(Math.min(numero(form.cartao), entradas));
    const despesas = centavos(numero(form.despesas));
    const imposto = centavos((entradas * numero(form.impostoPct)) / 100);
    const taxaCartao = centavos((cartao * numero(form.taxaCartaoPct)) / 100);
    return {
      entradas,
      cartao,
      despesas,
      imposto,
      taxaCartao,
      sobrou: centavos(entradas - imposto - taxaCartao - despesas),
    };
  }, [form]);

  const campo = (nome) => ({
    value: form[nome],
    onChange: (e) => setForm((f) => ({ ...f, [nome]: e.target.value })),
  });

  const fechar = async () => {
    setSalvando(true);
    try {
      if (salvarPadrao) {
        await api.put("/finance/cash-closing/settings", {
          impostoPct: form.impostoPct,
          taxaCartaoPct: form.taxaCartaoPct,
        });
      }
      const { data } = await api.post("/finance/cash-closing", { date: dia, ...form });
      setPrevia((p) => (p ? { ...p, fechamento: data } : p));
      toast.success(`Caixa de ${dataBR(dia)} fechado. Sobrou ${formatMoney(data.sobrou)}.`);
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const apagar = async (f) => {
    if (!window.confirm(`Apagar o fechamento de ${dataBR(f.date)}?`)) return;
    try {
      await api.delete(`/finance/cash-closings/${f.id}`);
      carregarHistorico();
    } catch (err) {
      toastError(err);
    }
  };

  const movimento = previa?.movimento;
  const fechado = previa?.fechamento;
  const diferente = (conferido, sistema) =>
    movimento && Math.abs(numero(conferido) - sistema) >= 0.01;

  const linhaDaConta = (rotulo, valor, sinal = "") => (
    <TableRow>
      <TableCell>{rotulo}</TableCell>
      <TableCell align="right">
        {sinal}
        {formatMoney(valor)}
      </TableCell>
    </TableRow>
  );

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>Fechamento do caixa</DialogTitle>
      <Tabs
        value={aba}
        onChange={(e, v) => setAba(v)}
        indicatorColor="primary"
        textColor="primary"
        style={{ paddingLeft: 16 }}
      >
        <Tab label="Fechar o dia" />
        <Tab label="Histórico do mês" />
      </Tabs>

      <DialogContent dividers>
        {aba === 0 && (
          <>
            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <TextField
                label="Dia"
                type="date"
                size="small"
                variant="outlined"
                value={dia}
                onChange={(e) => setDia(e.target.value)}
                inputProps={{ max: hojeNoBrasil() }}
                InputLabelProps={{ shrink: true }}
              />
              {carregando && <CircularProgress size={20} />}
              {fechado && !carregando && (
                <Typography className={classes.dica}>
                  Dia já fechado
                  {fechado.user ? ` por ${fechado.user.name}` : ""}. Fechar de novo
                  substitui o fechamento.
                </Typography>
              )}
            </div>

            {movimento && (
              <Typography className={classes.dica} style={{ marginTop: 8 }}>
                No Caixa, pago neste dia: entrou {formatMoney(movimento.entradas)}
                {movimento.porForma.length
                  ? ` (${movimento.porForma
                      .map((p) => `${p.forma} ${formatMoney(p.total)}`)
                      .join(" · ")})`
                  : ""}
                {" "}e saiu {formatMoney(movimento.despesas)} em despesas.
              </Typography>
            )}

            <div className={classes.campos}>
              <TextField
                label="Entrou no dia (R$)"
                type="number"
                size="small"
                variant="outlined"
                {...campo("entradas")}
                helperText={
                  diferente(form.entradas, movimento?.entradas)
                    ? `Caixa: ${formatMoney(movimento.entradas)}`
                    : " "
                }
              />
              <TextField
                label="Desse total, em cartão (R$)"
                type="number"
                size="small"
                variant="outlined"
                {...campo("cartao")}
                helperText={
                  diferente(form.cartao, movimento?.cartao)
                    ? `Caixa: ${formatMoney(movimento.cartao)}`
                    : " "
                }
              />
              <TextField
                label="Imposto (%)"
                type="number"
                size="small"
                variant="outlined"
                {...campo("impostoPct")}
                helperText="sobre o que entrou"
              />
              <TextField
                label="Taxa do cartão (%)"
                type="number"
                size="small"
                variant="outlined"
                {...campo("taxaCartaoPct")}
                helperText="sobre o recebido em cartão"
              />
              <TextField
                label="Despesas do dia (R$)"
                type="number"
                size="small"
                variant="outlined"
                {...campo("despesas")}
                helperText={
                  diferente(form.despesas, movimento?.despesas)
                    ? `Caixa: ${formatMoney(movimento.despesas)}`
                    : " "
                }
              />
            </div>

            <TextField
              label="Observação"
              size="small"
              variant="outlined"
              fullWidth
              multiline
              {...campo("notes")}
              style={{ marginTop: 4 }}
            />

            {admin && (
              <FormControlLabel
                control={
                  <Checkbox
                    color="primary"
                    checked={salvarPadrao}
                    onChange={(e) => setSalvarPadrao(e.target.checked)}
                  />
                }
                label="Usar estes percentuais como padrão da empresa"
              />
            )}

            <Table size="small" className={classes.conta}>
              <TableBody>
                {linhaDaConta("Entrou no dia", conta.entradas)}
                {linhaDaConta(
                  `Imposto (${numero(form.impostoPct).toLocaleString("pt-BR")}%)`,
                  conta.imposto,
                  "− "
                )}
                {linhaDaConta(
                  `Taxa do cartão (${numero(form.taxaCartaoPct).toLocaleString(
                    "pt-BR"
                  )}% sobre ${formatMoney(conta.cartao)})`,
                  conta.taxaCartao,
                  "− "
                )}
                {linhaDaConta("Despesas do dia", conta.despesas, "− ")}
                <TableRow className={classes.ultima}>
                  <TableCell>Sobrou</TableCell>
                  <TableCell
                    align="right"
                    className={conta.sobrou < 0 ? classes.negativo : classes.positivo}
                  >
                    {formatMoney(conta.sobrou)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </>
        )}

        {aba === 1 && (
          <>
            <TextField
              label="Mês"
              type="month"
              size="small"
              variant="outlined"
              value={mes}
              onChange={(e) => setMes(e.target.value)}
              InputLabelProps={{ shrink: true }}
            />
            {!historico && <CircularProgress size={20} style={{ marginLeft: 12 }} />}
            {historico && !historico.fechamentos.length && (
              <Typography className={classes.dica} style={{ marginTop: 12 }}>
                Nenhum dia fechado neste mês. Use a aba "Fechar o dia" no fim do
                expediente.
              </Typography>
            )}
            {historico && historico.fechamentos.length > 0 && (
              <Table size="small" style={{ marginTop: 12 }}>
                <TableHead>
                  <TableRow>
                    <TableCell>Dia</TableCell>
                    <TableCell align="right">Entrou</TableCell>
                    <TableCell align="right">Imposto</TableCell>
                    <TableCell align="right">Taxa cartão</TableCell>
                    <TableCell align="right">Despesas</TableCell>
                    <TableCell align="right">Sobrou</TableCell>
                    <TableCell>Fechado por</TableCell>
                    {admin && <TableCell />}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {historico.fechamentos.map((f) => (
                    <TableRow key={f.id} hover>
                      <TableCell>
                        <Button
                          size="small"
                          color="primary"
                          onClick={() => {
                            setDia(f.date);
                            setAba(0);
                          }}
                        >
                          {dataBR(f.date)}
                        </Button>
                      </TableCell>
                      <TableCell align="right">{formatMoney(f.entradas)}</TableCell>
                      <TableCell align="right">{formatMoney(f.imposto)}</TableCell>
                      <TableCell align="right">{formatMoney(f.taxaCartao)}</TableCell>
                      <TableCell align="right">{formatMoney(f.despesas)}</TableCell>
                      <TableCell
                        align="right"
                        className={f.sobrou < 0 ? classes.negativo : classes.positivo}
                        style={{ fontWeight: 700 }}
                      >
                        {formatMoney(f.sobrou)}
                      </TableCell>
                      <TableCell>{f.user?.name || "—"}</TableCell>
                      {admin && (
                        <TableCell padding="none">
                          <Tooltip title="Apagar fechamento">
                            <IconButton
                              size="small"
                              aria-label="Apagar fechamento"
                              onClick={() => apagar(f)}
                            >
                              <DeleteOutlineIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                  <TableRow className={classes.ultima}>
                    <TableCell>Total ({historico.total.dias} dias)</TableCell>
                    <TableCell align="right">{formatMoney(historico.total.entradas)}</TableCell>
                    <TableCell align="right">{formatMoney(historico.total.imposto)}</TableCell>
                    <TableCell align="right">{formatMoney(historico.total.taxaCartao)}</TableCell>
                    <TableCell align="right">{formatMoney(historico.total.despesas)}</TableCell>
                    <TableCell
                      align="right"
                      className={historico.total.sobrou < 0 ? classes.negativo : classes.positivo}
                    >
                      {formatMoney(historico.total.sobrou)}
                    </TableCell>
                    <TableCell />
                    {admin && <TableCell />}
                  </TableRow>
                </TableBody>
              </Table>
            )}
          </>
        )}
      </DialogContent>

      <DialogActions>
        <Button onClick={onClose} color="secondary">
          Fechar janela
        </Button>
        {aba === 0 && (
          <Button
            onClick={fechar}
            color="primary"
            variant="contained"
            disabled={salvando || carregando || !previa}
          >
            {fechado ? "Fechar de novo" : "Fechar caixa do dia"}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
};

export default FechamentoDeCaixaModal;
