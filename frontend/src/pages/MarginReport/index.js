import React, { useState, useEffect, useCallback } from "react";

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
import Tooltip from "@material-ui/core/Tooltip";
import WarningOutlinedIcon from "@material-ui/icons/ReportProblemOutlined";
import TrendingUpOutlinedIcon from "@material-ui/icons/TrendingUpOutlined";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import Title from "../../components/Title";
import EmptyState from "../../components/EmptyState";
import TableRowSkeleton from "../../components/TableRowSkeleton";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { formatMoney, formatDate, mesCorrente } from "../../helpers/finance";

const useStyles = makeStyles((theme) => ({
  mainPaper: {
    flex: 1,
    padding: theme.spacing(1),
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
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
}));

const VERDE = "#16A34A";
const VERMELHO = "#DC2626";

const MarginReport = () => {
  const classes = useStyles();
  const periodo = mesCorrente();

  const [dados, setDados] = useState(null);
  const [loading, setLoading] = useState(false);
  const [dateFrom, setDateFrom] = useState(periodo.from);
  const [dateTo, setDateTo] = useState(periodo.to);

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/reports/margin", {
        params: { dateFrom, dateTo },
      });
      setDados(data);
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo]);

  useEffect(() => {
    const t = setTimeout(carregar, 300);
    return () => clearTimeout(t);
  }, [carregar]);

  const totais = dados?.totais;
  const linhas = dados?.linhas || [];
  const aparelhos = dados?.aparelhos;

  const cartao = (rotulo, valor, cor, dica) => (
    <Grid item xs={12} sm={4}>
      <div className={classes.cartao}>
        <div className={classes.rotulo}>{rotulo}</div>
        <div className={classes.valor} style={{ color: cor }}>
          {valor}
        </div>
        {dica && (
          <div style={{ fontSize: "0.6875rem", opacity: 0.7 }}>{dica}</div>
        )}
      </div>
    </Grid>
  );

  return (
    <MainContainer>
      <MainHeader>
        <Title subtitle="Quanto sobrou em cada O.S. concluída e em cada aparelho usado vendido, depois dos custos.">
          Margem
        </Title>
        <MainHeaderButtonsWrapper>
          <TextField
            size="small"
            variant="outlined"
            label="De"
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            InputLabelProps={{ shrink: true }}
          />
          <TextField
            size="small"
            variant="outlined"
            label="Até"
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            InputLabelProps={{ shrink: true }}
          />
        </MainHeaderButtonsWrapper>
      </MainHeader>

      <Paper className={classes.mainPaper} variant="outlined">
        {/*
          O aviso não é decoração. Só item com produto vinculado tem custo
          conhecido; o resto entra na receita e não no custo, o que INFLA a
          margem. Esconder isso levaria o lojista a decidir preço em cima de um
          lucro que não existe.
        */}
        {totais && totais.ordensComItemSemCusto > 0 && (
          <div className={classes.alerta}>
            <WarningOutlinedIcon style={{ fontSize: 16 }} />
            <span>
              {totais.ordensComItemSemCusto} de {totais.ordens} O.S. têm peça sem
              custo cadastrado ({totais.cobertura}% de cobertura). A margem real
              é <strong>menor</strong> do que a mostrada aqui — vincule as peças
              ao estoque para o número fechar.
            </span>
          </div>
        )}

        {totais && totais.ordensSemDataDeSaida > 0 && (
          <div className={classes.alerta}>
            <WarningOutlinedIcon style={{ fontSize: 16 }} />
            <span>
              {totais.ordensSemDataDeSaida} O.S. concluída(s) sem data de saída
              ficaram <strong>fora</strong> deste relatório. Abra cada uma e
              preencha a "Data de saída" para ela entrar no período certo.
            </span>
          </div>
        )}

        {totais && (
          <Grid container spacing={1} className={classes.resumo}>
            {cartao("Receita", formatMoney(totais.receita), undefined, `${totais.ordens} O.S.`)}
            {cartao("Custo das peças", formatMoney(totais.custo), VERMELHO)}
            {cartao(
              "Lucro",
              formatMoney(totais.lucro),
              totais.lucro >= 0 ? VERDE : VERMELHO,
              totais.margem !== null ? `margem ${totais.margem}%` : undefined
            )}
          </Grid>
        )}

        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>O.S.</TableCell>
              <TableCell>Cliente</TableCell>
              <TableCell>Técnico</TableCell>
              <TableCell>Fechada em</TableCell>
              <TableCell align="right">Receita</TableCell>
              <TableCell align="right">Peças</TableCell>
              <TableCell align="right">Lucro</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {linhas.map((linha) => (
              <TableRow key={linha.id}>
                <TableCell>
                  {String(linha.number).padStart(4, "0")}
                  {linha.itensSemCusto > 0 && (
                    <Tooltip
                      title={`${linha.itensSemCusto} peça(s) sem custo cadastrado — o lucro aqui está superestimado`}
                    >
                      <WarningOutlinedIcon
                        style={{ fontSize: 13, marginLeft: 4, verticalAlign: "middle" }}
                      />
                    </Tooltip>
                  )}
                </TableCell>
                <TableCell>{linha.customerName || "—"}</TableCell>
                <TableCell>{linha.technician || "—"}</TableCell>
                <TableCell>
                  {linha.closedAt
                    ? formatDate(String(linha.closedAt).slice(0, 10))
                    : "—"}
                </TableCell>
                <TableCell align="right" className={classes.numero}>
                  {formatMoney(linha.receita)}
                </TableCell>
                <TableCell align="right" className={classes.numero}>
                  {formatMoney(linha.custo)}
                </TableCell>
                <TableCell
                  align="right"
                  className={classes.numero}
                  style={{
                    color: linha.lucro >= 0 ? VERDE : VERMELHO,
                    fontWeight: 600,
                  }}
                >
                  {formatMoney(linha.lucro)}
                  {linha.margem !== null && (
                    <Typography
                      variant="caption"
                      style={{ display: "block", opacity: 0.7 }}
                    >
                      {linha.margem}%
                    </Typography>
                  )}
                </TableCell>
              </TableRow>
            ))}

            {loading && <TableRowSkeleton columns={7} />}

            {!loading && !linhas.length && (
              <EmptyState
                colSpan={7}
                icon={<TrendingUpOutlinedIcon />}
                title="Nenhuma O.S. concluída no período"
                description="A margem é calculada sobre O.S. fechadas. Conclua uma ordem de serviço para ela aparecer aqui."
              />
            )}
          </TableBody>
        </Table>
        {/*
          Aparelhos usados vendidos no período: venda menos o custo TOTAL do
          aparelho (valor pago ao vendedor + peças e serviços aplicados).
          Só aparece quando houve venda — loja que não revende não vê nada.
        */}
        {aparelhos && aparelhos.linhas.length > 0 && (
          <>
            <Typography variant="h6" style={{ margin: "24px 0 8px", fontSize: "1rem", fontWeight: 700 }}>
              Aparelhos usados vendidos
            </Typography>
            <Grid container spacing={1} className={classes.resumo}>
              {cartao("Vendas", formatMoney(aparelhos.totais.receita), undefined, `${aparelhos.totais.aparelhos} aparelho(s)`)}
              {cartao("Custo dos aparelhos", formatMoney(aparelhos.totais.custo), VERMELHO, "compra + peças e serviços")}
              {cartao(
                "Lucro",
                formatMoney(aparelhos.totais.lucro),
                aparelhos.totais.lucro >= 0 ? VERDE : VERMELHO,
                aparelhos.totais.margem !== null ? `margem ${aparelhos.totais.margem}%` : undefined
              )}
            </Grid>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Nº</TableCell>
                  <TableCell>Aparelho</TableCell>
                  <TableCell>Comprador</TableCell>
                  <TableCell>Vendido em</TableCell>
                  <TableCell align="right">Venda</TableCell>
                  <TableCell align="right">Compra</TableCell>
                  <TableCell align="right">Peças/serviços</TableCell>
                  <TableCell align="right">Lucro</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {aparelhos.linhas.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>{l.numero}</TableCell>
                    <TableCell>
                      {l.rotulo}
                      <Typography variant="caption" style={{ display: "block", opacity: 0.7 }}>
                        IMEI {l.imei1 || "—"}
                      </Typography>
                    </TableCell>
                    <TableCell>{l.buyerName || "—"}</TableCell>
                    <TableCell>{l.soldAt ? new Date(l.soldAt).toLocaleDateString("pt-BR") : "—"}</TableCell>
                    <TableCell align="right" className={classes.numero}>{formatMoney(l.receita)}</TableCell>
                    <TableCell align="right" className={classes.numero}>{formatMoney(l.compra)}</TableCell>
                    <TableCell align="right" className={classes.numero}>{formatMoney(l.custosExtras)}</TableCell>
                    <TableCell
                      align="right"
                      className={classes.numero}
                      style={{ color: l.lucro >= 0 ? VERDE : VERMELHO, fontWeight: 600 }}
                    >
                      {formatMoney(l.lucro)}
                      {l.margem !== null && (
                        <Typography variant="caption" style={{ display: "block", opacity: 0.7 }}>
                          {l.margem}%
                        </Typography>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </Paper>
    </MainContainer>
  );
};

export default MarginReport;
