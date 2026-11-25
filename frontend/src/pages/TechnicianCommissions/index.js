import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import Paper from "@material-ui/core/Paper";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import TextField from "@material-ui/core/TextField";
import Grid from "@material-ui/core/Grid";
import Typography from "@material-ui/core/Typography";
import Button from "@material-ui/core/Button";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import Collapse from "@material-ui/core/Collapse";
import Chip from "@material-ui/core/Chip";
import Select from "@material-ui/core/Select";
import MenuItem from "@material-ui/core/MenuItem";
import FormControl from "@material-ui/core/FormControl";
import InputLabel from "@material-ui/core/InputLabel";
import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";

import ChevronLeftIcon from "@material-ui/icons/ChevronLeft";
import ChevronRightIcon from "@material-ui/icons/ChevronRight";
import KeyboardArrowDownIcon from "@material-ui/icons/KeyboardArrowDown";
import KeyboardArrowUpIcon from "@material-ui/icons/KeyboardArrowUp";
import GridOnOutlinedIcon from "@material-ui/icons/GridOnOutlined";
import PictureAsPdfOutlinedIcon from "@material-ui/icons/PictureAsPdfOutlined";
import WarningOutlinedIcon from "@material-ui/icons/ReportProblemOutlined";
import UndoOutlinedIcon from "@material-ui/icons/UndoOutlined";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import Title from "../../components/Title";
import EmptyState from "../../components/EmptyState";
import TableRowSkeleton from "../../components/TableRowSkeleton";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { formatMoney } from "../../helpers/finance";

/*
 * Comissão dos técnicos (2026-11-25). A conta é do servidor
 * (`ComissaoDoTecnicoService`): cada O.S. concluída guarda o %, a base e o
 * valor. Esta tela só soma por técnico, exporta e fecha a semana.
 */

const useStyles = makeStyles((theme) => ({
  mainPaper: {
    flex: 1,
    padding: theme.spacing(1.5),
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  barra: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: theme.spacing(1),
    marginBottom: theme.spacing(1.5),
  },
  // As setas e as duas datas são uma peça só: quebrar no meio deixava a seta
  // da semana anterior sozinha numa linha.
  periodo: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(0.5),
    flexWrap: "nowrap",
    maxWidth: "100%",
    [theme.breakpoints.down("xs")]: { width: "100%" },
  },
  data: {
    width: 160,
    [theme.breakpoints.down("xs")]: {
      width: "auto",
      flex: "1 1 0",
      minWidth: 0,
      "& input": { paddingLeft: 8, paddingRight: 4, fontSize: 14 },
    },
  },
  rolagem: { overflowX: "auto", width: "100%" },
  cartao: {
    padding: theme.spacing(1.5),
    borderRadius: 12,
    border: `1px solid ${theme.palette.borda}`,
    backgroundColor: theme.palette.superficie,
    height: "100%",
  },
  rotulo: {
    fontSize: 11,
    fontWeight: 600,
    color: theme.palette.text.secondary,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  valor: {
    fontSize: "1.25rem",
    fontWeight: 700,
    lineHeight: 1.2,
    fontVariantNumeric: "tabular-nums",
  },
  resumo: { marginBottom: theme.spacing(1.5) },
  numero: { fontVariantNumeric: "tabular-nums" },
  alerta: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    fontSize: "0.75rem",
    color: theme.palette.type === "light" ? "#B45309" : "#F9A559",
    backgroundColor: theme.palette.type === "light" ? "#FEF6E7" : "rgba(249,165,89,0.12)",
    border: `1px solid ${theme.palette.type === "light" ? "#F5D9A8" : "rgba(249,165,89,0.35)"}`,
    borderRadius: 8,
    padding: theme.spacing(1, 1.25),
    marginBottom: theme.spacing(1.5),
  },
  config: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: theme.spacing(1),
    padding: theme.spacing(1.25),
    borderRadius: 12,
    border: `1px solid ${theme.palette.borda}`,
    marginBottom: theme.spacing(1.5),
  },
  secao: { marginTop: theme.spacing(2), marginBottom: theme.spacing(0.5), fontWeight: 700 },
  detalhe: { backgroundColor: theme.palette.superficie2 },
}));

// Dia civil do Brasil, não o do navegador nem o UTC.
const hojeNoBrasil = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

const somarDias = (dia, n) => {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const semanaDe = (dia) => {
  const d = new Date(`${dia}T12:00:00Z`);
  const desdeSegunda = (d.getUTCDay() + 6) % 7;
  const de = somarDias(dia, -desdeSegunda);
  return { de, ate: somarDias(de, 6) };
};

const dataBr = (dia) => {
  if (!dia) return "";
  const [a, m, d] = String(dia).slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
};

const instanteBr = (v) =>
  v ? new Date(v).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "";

const BASE = { servico: "Mão de obra", total: "Total" };
const VERDE = "#16A34A";

const LinhaDoTecnico = ({ tecnico }) => {
  const classes = useStyles();
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <TableRow hover>
        <TableCell padding="checkbox">
          <IconButton
            size="small"
            aria-label={aberto ? "Esconder as O.S." : "Ver as O.S."}
            onClick={() => setAberto((a) => !a)}
          >
            {aberto ? <KeyboardArrowUpIcon /> : <KeyboardArrowDownIcon />}
          </IconButton>
        </TableCell>
        <TableCell>{tecnico.nome}</TableCell>
        <TableCell align="right" className={classes.numero}>{tecnico.quantidade}</TableCell>
        <TableCell align="right" className={classes.numero}>{formatMoney(tecnico.base)}</TableCell>
        <TableCell align="right" className={classes.numero}>
          <strong>{formatMoney(tecnico.valor)}</strong>
        </TableCell>
        <TableCell align="right" className={classes.numero} style={{ color: VERDE }}>
          {formatMoney(tecnico.pago)}
        </TableCell>
        <TableCell align="right" className={classes.numero}>{formatMoney(tecnico.pendente)}</TableCell>
      </TableRow>
      <TableRow>
        <TableCell style={{ padding: 0 }} colSpan={7}>
          <Collapse in={aberto} unmountOnExit>
            <Table size="small" className={classes.detalhe}>
              <TableHead>
                <TableRow>
                  <TableCell>O.S.</TableCell>
                  <TableCell>Concluída</TableCell>
                  <TableCell>Cliente</TableCell>
                  <TableCell>Equipamento</TableCell>
                  <TableCell align="right">Base</TableCell>
                  <TableCell align="right">%</TableCell>
                  <TableCell align="right">Comissão</TableCell>
                  <TableCell>Situação</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {tecnico.ordens.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell>
                      <a href={`/service-orders?os=${o.id}`}>{o.numero}</a>
                    </TableCell>
                    <TableCell>{instanteBr(o.concluidaEm)}</TableCell>
                    <TableCell>{o.cliente}</TableCell>
                    <TableCell>{o.equipamento}</TableCell>
                    <TableCell align="right" className={classes.numero}>
                      {BASE[o.baseTipo]} {formatMoney(o.baseValor)}
                    </TableCell>
                    <TableCell align="right" className={classes.numero}>
                      {String(o.percentual).replace(".", ",")}%
                    </TableCell>
                    <TableCell align="right" className={classes.numero}>{formatMoney(o.valor)}</TableCell>
                    <TableCell>
                      {o.pagoEm ? (
                        <Chip size="small" label={`Pago ${instanteBr(o.pagoEm)}`} style={{ color: VERDE }} variant="outlined" />
                      ) : (
                        <Chip size="small" label="Em aberto" variant="outlined" />
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Collapse>
        </TableCell>
      </TableRow>
    </>
  );
};

const TechnicianCommissions = () => {
  const classes = useStyles();
  const [periodo, setPeriodo] = useState(() => semanaDe(hojeNoBrasil()));
  const [dados, setDados] = useState(null);
  const [loading, setLoading] = useState(false);
  const [config, setConfig] = useState({ rate: "", base: "servico" });
  const [configSalva, setConfigSalva] = useState({ rate: "", base: "servico" });
  const [fechando, setFechando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [baixandoPdf, setBaixandoPdf] = useState(false);

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/technician-commissions", { params: periodo });
      setDados(data);
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  }, [periodo]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  useEffect(() => {
    api
      .get("/technician-commissions/settings")
      .then(({ data }) => {
        const c = { rate: data.rate === null ? "" : String(data.rate), base: data.base || "servico" };
        setConfig(c);
        setConfigSalva(c);
      })
      .catch(toastError);
  }, []);

  const salvarConfig = async () => {
    try {
      const { data } = await api.put("/technician-commissions/settings", config);
      const c = { rate: data.rate === null ? "" : String(data.rate), base: data.base || "servico" };
      setConfig(c);
      setConfigSalva(c);
      toast.success("Padrão salvo. Vale para as O.S. concluídas daqui em diante.");
    } catch (err) {
      toastError(err);
    }
  };

  const andarSemana = (n) => {
    const de = somarDias(periodo.de, 7 * n);
    setPeriodo({ de, ate: somarDias(de, 6) });
  };

  const fecharSemana = async () => {
    setFechando(true);
    try {
      const { data } = await api.post("/technician-commissions/close", periodo);
      toast.success(`Semana fechada: ${data.fechamentos.length} técnico(s) marcados como pagos.`);
      setConfirmar(false);
      carregar();
    } catch (err) {
      toastError(err);
    } finally {
      setFechando(false);
    }
  };

  const desfazer = async (fechamento) => {
    if (
      !window.confirm(
        `Desfazer o fechamento de ${fechamento.technicianName || "técnico"} (${formatMoney(fechamento.total)})? As O.S. voltam para "em aberto".`
      )
    )
      return;
    try {
      await api.delete(`/technician-commissions/closings/${fechamento.id}`);
      carregar();
    } catch (err) {
      toastError(err);
    }
  };

  const exportarExcel = async () => {
    if (!dados) return;
    const XLSX = await import("xlsx");
    const resumo = [
      ["Técnico", "O.S.", "Base (R$)", "Comissão (R$)", "Pago (R$)", "Em aberto (R$)"],
      ...dados.tecnicos.map((t) => [t.nome, t.quantidade, t.base, t.valor, t.pago, t.pendente]),
      ["Total", dados.totais.quantidade, dados.totais.base, dados.totais.valor, dados.totais.pago, dados.totais.pendente],
    ];
    const detalhe = [
      ["Técnico", "O.S.", "Concluída", "Cliente", "Equipamento", "Base", "Valor da base (R$)", "%", "Comissão (R$)", "Situação"],
      ...dados.tecnicos.flatMap((t) =>
        t.ordens.map((o) => [
          t.nome,
          o.numero,
          instanteBr(o.concluidaEm),
          o.cliente || "",
          o.equipamento || "",
          BASE[o.baseTipo] || "",
          o.baseValor,
          o.percentual,
          o.valor,
          o.pagoEm ? `Pago ${instanteBr(o.pagoEm)}` : "Em aberto",
        ])
      ),
    ];
    const livro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(livro, XLSX.utils.aoa_to_sheet(resumo), "Resumo");
    XLSX.utils.book_append_sheet(livro, XLSX.utils.aoa_to_sheet(detalhe), "O.S.");
    XLSX.writeFile(livro, `comissoes-${periodo.de}-a-${periodo.ate}.xlsx`);
  };

  const exportarPdf = async () => {
    setBaixandoPdf(true);
    try {
      const { data } = await api.get("/technician-commissions/pdf", {
        params: periodo,
        responseType: "blob",
      });
      const url = URL.createObjectURL(data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `comissoes-${periodo.de}-a-${periodo.ate}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      toastError(err);
    } finally {
      setBaixandoPdf(false);
    }
  };

  const semNada = dados && !dados.tecnicos.length;
  const semComissao = dados ? dados.semComissao.semTecnico + dados.semComissao.semPercentual : 0;
  const pendente = dados ? dados.totais.pendente : 0;
  const configMudou = config.rate !== configSalva.rate || config.base !== configSalva.base;

  return (
    <MainContainer>
      <MainHeader>
        <Title subtitle="Calculada quando a O.S. é concluída, sobre a mão de obra ou o total.">
          Comissão dos técnicos
        </Title>
        <MainHeaderButtonsWrapper>
          <Button variant="outlined" color="primary" startIcon={<GridOnOutlinedIcon />} onClick={exportarExcel} disabled={!dados || semNada}>
            Excel
          </Button>
          <Button variant="outlined" color="primary" startIcon={<PictureAsPdfOutlinedIcon />} onClick={exportarPdf} disabled={!dados || semNada || baixandoPdf}>
            PDF
          </Button>
          <Button variant="contained" color="primary" onClick={() => setConfirmar(true)} disabled={!dados || pendente <= 0}>
            Fechar semana
          </Button>
        </MainHeaderButtonsWrapper>
      </MainHeader>
      <Paper className={classes.mainPaper} variant="outlined">
        <div className={classes.barra}>
          <div className={classes.periodo}>
          <Tooltip title="Semana anterior">
            <IconButton size="small" aria-label="Semana anterior" onClick={() => andarSemana(-1)}>
              <ChevronLeftIcon />
            </IconButton>
          </Tooltip>
          <TextField
            type="date"
            label="De"
            size="small"
            variant="outlined"
            value={periodo.de}
            className={classes.data}
            InputLabelProps={{ shrink: true }}
            inputProps={{ max: periodo.ate }}
            onChange={(e) => e.target.value && setPeriodo((p) => ({ ...p, de: e.target.value }))}
          />
          <TextField
            type="date"
            label="Até"
            size="small"
            variant="outlined"
            value={periodo.ate}
            className={classes.data}
            InputLabelProps={{ shrink: true }}
            inputProps={{ min: periodo.de }}
            onChange={(e) => e.target.value && setPeriodo((p) => ({ ...p, ate: e.target.value }))}
          />
          <Tooltip title="Próxima semana">
            <IconButton size="small" aria-label="Próxima semana" onClick={() => andarSemana(1)}>
              <ChevronRightIcon />
            </IconButton>
          </Tooltip>
          </div>
          <Button size="small" onClick={() => setPeriodo(semanaDe(hojeNoBrasil()))}>
            Esta semana
          </Button>
        </div>

        <div className={classes.config}>
          <Typography variant="body2" style={{ fontWeight: 600 }}>
            Padrão da empresa
          </Typography>
          <TextField
            label="%"
            type="number"
            size="small"
            variant="outlined"
            style={{ width: 100 }}
            value={config.rate}
            inputProps={{ min: 0, max: 100, step: "0.01" }}
            onChange={(e) => setConfig((c) => ({ ...c, rate: e.target.value }))}
          />
          <FormControl size="small" variant="outlined" style={{ minWidth: 160 }}>
            <InputLabel id="base-padrao">Sobre</InputLabel>
            <Select
              labelId="base-padrao"
              label="Sobre"
              value={config.base}
              onChange={(e) => setConfig((c) => ({ ...c, base: e.target.value }))}
            >
              <MenuItem value="servico">Mão de obra</MenuItem>
              <MenuItem value="total">Total da O.S.</MenuItem>
            </Select>
          </FormControl>
          <Button size="small" variant="outlined" color="primary" disabled={!configMudou} onClick={salvarConfig}>
            Salvar
          </Button>
          <Typography variant="caption" color="textSecondary">
            Vale para quem não tem % próprio (Usuários › editar › Comissão como técnico).
          </Typography>
        </div>

        {dados && (
          <Grid container spacing={1} className={classes.resumo}>
            {[
              ["Comissão no período", dados.totais.valor],
              ["Em aberto", dados.totais.pendente],
              ["Pago", dados.totais.pago],
            ].map(([rotulo, v]) => (
              <Grid item xs={6} md={3} key={rotulo}>
                <div className={classes.cartao}>
                  <div className={classes.rotulo}>{rotulo}</div>
                  <div className={classes.valor}>{formatMoney(v)}</div>
                </div>
              </Grid>
            ))}
            <Grid item xs={6} md={3}>
              <div className={classes.cartao}>
                <div className={classes.rotulo}>O.S. com comissão</div>
                <div className={classes.valor}>{dados.totais.quantidade}</div>
              </div>
            </Grid>
          </Grid>
        )}

        {semComissao > 0 && (
          <div className={classes.alerta}>
            <WarningOutlinedIcon fontSize="small" />
            {semComissao} O.S. concluída(s) no período sem comissão:{" "}
            {dados.semComissao.semTecnico} sem técnico e {dados.semComissao.semPercentual} com técnico
            sem % configurado. Defina o técnico na O.S. ou o % acima.
          </div>
        )}

        <div className={classes.rolagem}>
        <Table size="small" style={{ minWidth: semNada ? 0 : 560 }}>
          {!semNada && (
          <TableHead>
            <TableRow>
              <TableCell padding="checkbox" aria-label="Abrir" />
              <TableCell>Técnico</TableCell>
              <TableCell align="right">O.S.</TableCell>
              <TableCell align="right">Base</TableCell>
              <TableCell align="right">Comissão</TableCell>
              <TableCell align="right">Pago</TableCell>
              <TableCell align="right">Em aberto</TableCell>
            </TableRow>
          </TableHead>
          )}
          <TableBody>
            {loading && !dados && <TableRowSkeleton columns={7} />}
            {dados && dados.tecnicos.map((t) => <LinhaDoTecnico key={t.userId ?? "sem"} tecnico={t} />)}
            {semNada && (
              <EmptyState
                colSpan={7}
                title="Nenhuma comissão neste período"
                description="A comissão aparece quando uma O.S. com técnico é concluída. Configure o % padrão acima ou no cadastro de cada técnico."
              />
            )}
          </TableBody>
        </Table>
        </div>

        {dados && dados.fechamentos.length > 0 && (
          <>
            <Typography variant="subtitle2" className={classes.secao}>
              Fechamentos neste período
            </Typography>
            <div className={classes.rolagem}>
            <Table size="small" style={{ minWidth: 560 }}>
              <TableHead>
                <TableRow>
                  <TableCell>Técnico</TableCell>
                  <TableCell>Período</TableCell>
                  <TableCell align="right">O.S.</TableCell>
                  <TableCell align="right">Total pago</TableCell>
                  <TableCell>Fechado por</TableCell>
                  <TableCell align="right" />
                </TableRow>
              </TableHead>
              <TableBody>
                {dados.fechamentos.map((f) => (
                  <TableRow key={f.id}>
                    <TableCell>{f.technicianName || "Técnico removido"}</TableCell>
                    <TableCell>
                      {dataBr(f.periodStart)} a {dataBr(f.periodEnd)}
                    </TableCell>
                    <TableCell align="right" className={classes.numero}>{f.ordersCount}</TableCell>
                    <TableCell align="right" className={classes.numero}>{formatMoney(f.total)}</TableCell>
                    <TableCell>
                      {f.closedByName} · {instanteBr(f.createdAt)}
                    </TableCell>
                    <TableCell align="right">
                      <Tooltip title="Desfazer o fechamento">
                        <IconButton size="small" aria-label="Desfazer o fechamento" onClick={() => desfazer(f)}>
                          <UndoOutlinedIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            </div>
          </>
        )}
      </Paper>

      <Dialog open={confirmar} onClose={() => !fechando && setConfirmar(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Fechar a semana</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" paragraph>
            {dataBr(periodo.de)} a {dataBr(periodo.ate)}. A comissão em aberto será marcada como paga:
          </Typography>
          {dados &&
            dados.tecnicos
              .filter((t) => t.pendente > 0)
              .map((t) => (
                <Typography variant="body2" key={t.userId ?? "sem"}>
                  {t.nome}: <strong>{formatMoney(t.pendente)}</strong>
                </Typography>
              ))}
          <Typography variant="caption" color="textSecondary" component="div" style={{ marginTop: 12 }}>
            Não lança nada no Caixa. Dá para desfazer depois, na lista de fechamentos.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmar(false)} disabled={fechando}>
            Cancelar
          </Button>
          <Button variant="contained" color="primary" onClick={fecharSemana} disabled={fechando}>
            {fechando ? "Fechando..." : `Fechar e marcar ${formatMoney(pendente)} como pago`}
          </Button>
        </DialogActions>
      </Dialog>
    </MainContainer>
  );
};

export default TechnicianCommissions;
