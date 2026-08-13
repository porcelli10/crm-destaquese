import React, { useState, useEffect, useCallback } from "react";

import { makeStyles } from "@material-ui/core/styles";
import Paper from "@material-ui/core/Paper";
import TextField from "@material-ui/core/TextField";
import MenuItem from "@material-ui/core/MenuItem";
import Grid from "@material-ui/core/Grid";
import Tooltip from "@material-ui/core/Tooltip";
import ArrowUpwardIcon from "@material-ui/icons/ArrowUpward";
import ArrowDownwardIcon from "@material-ui/icons/ArrowDownward";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import Title from "../../components/Title";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { formatMoney, formatDate, mesCorrente } from "../../helpers/finance";

const useStyles = makeStyles((theme) => ({
  mainPaper: {
    flex: 1,
    padding: theme.spacing(2),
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
    fontSize: "1.375rem",
    fontWeight: 700,
    lineHeight: 1.2,
    fontVariantNumeric: "tabular-nums",
  },
  variacao: {
    display: "inline-flex",
    alignItems: "center",
    gap: 2,
    fontSize: "0.6875rem",
    marginTop: 2,
  },
  grupo: { marginTop: theme.spacing(3) },
  tituloGrupo: {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.palette.primary.main,
    borderBottom: `1px solid ${theme.palette.primary.main}`,
    paddingBottom: 4,
    marginBottom: theme.spacing(1),
  },
  linha: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
    padding: "7px 0",
    borderBottom: `1px solid ${theme.palette.bordaSuave}`,
    fontSize: "0.8125rem",
  },
  categoria: { flex: 1, color: theme.palette.text.primary },
  barra: {
    width: 90,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.palette.bordaSuave,
    overflow: "hidden",
    flexShrink: 0,
  },
  preenchimento: { height: "100%", borderRadius: 3 },
  numeroLinha: {
    width: 110,
    textAlign: "right",
    fontVariantNumeric: "tabular-nums",
    fontWeight: 600,
  },
  percentual: {
    width: 48,
    textAlign: "right",
    fontSize: "0.6875rem",
    color: theme.palette.tintaSuave,
    fontVariantNumeric: "tabular-nums",
  },
  vazio: {
    fontSize: "0.75rem",
    color: theme.palette.tintaFraca,
    padding: theme.spacing(1.5, 0),
  },
  nota: {
    marginTop: theme.spacing(3),
    fontSize: "0.6875rem",
    color: theme.palette.tintaFraca,
    lineHeight: 1.6,
  },
}));

const VERDE = "#16A34A";
const VERMELHO = "#DC2626";

const Dre = () => {
  const classes = useStyles();
  const periodo = mesCorrente();

  const [dados, setDados] = useState(null);
  const [dateFrom, setDateFrom] = useState(periodo.from);
  const [dateTo, setDateTo] = useState(periodo.to);
  const [regime, setRegime] = useState("caixa");

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get("/finance/dre", {
        params: { dateFrom, dateTo, regime },
      });
      setDados(data);
    } catch (err) {
      toastError(err);
    }
  }, [dateFrom, dateTo, regime]);

  useEffect(() => {
    const t = setTimeout(carregar, 300);
    return () => clearTimeout(t);
  }, [carregar]);

  const variacao = (valor, positivoEBom = true) => {
    if (valor === null || valor === undefined) return null;
    const subiu = valor >= 0;
    const bom = positivoEBom ? subiu : !subiu;
    return (
      <span
        className={classes.variacao}
        style={{ color: bom ? VERDE : VERMELHO }}
      >
        {subiu ? (
          <ArrowUpwardIcon style={{ fontSize: 11 }} />
        ) : (
          <ArrowDownwardIcon style={{ fontSize: 11 }} />
        )}
        {Math.abs(valor)}% vs. período anterior
      </span>
    );
  };

  const grupo = (titulo, linhas, cor) => (
    <div className={classes.grupo}>
      <div className={classes.tituloGrupo}>{titulo}</div>
      {!linhas?.length && (
        <div className={classes.vazio}>Nada lançado no período.</div>
      )}
      {linhas?.map((l) => (
        <div className={classes.linha} key={l.categoria}>
          <span className={classes.categoria}>{l.categoria}</span>
          {/* A barra mostra o peso da categoria DENTRO do grupo — é o que
              responde "para onde foi o dinheiro" de relance. */}
          <span className={classes.barra}>
            <span
              className={classes.preenchimento}
              style={{
                width: `${l.participacao || 0}%`,
                backgroundColor: cor,
                display: "block",
              }}
            />
          </span>
          <span className={classes.percentual}>
            {l.participacao !== null ? `${l.participacao}%` : "—"}
          </span>
          <span className={classes.numeroLinha} style={{ color: cor }}>
            {formatMoney(l.total)}
          </span>
        </div>
      ))}
    </div>
  );

  const t = dados?.totais;
  const c = dados?.comparacao;

  return (
    <MainContainer>
      <MainHeader>
        <Title subtitle="Para onde foi o dinheiro da loja no período, por categoria.">
          DRE
        </Title>
        <MainHeaderButtonsWrapper>
          <Tooltip title="Caixa: o que entrou e saiu de fato. Competência: o que venceu no período, pago ou não.">
            <TextField
              select
              size="small"
              variant="outlined"
              label="Regime"
              value={regime}
              onChange={(e) => setRegime(e.target.value)}
              style={{ minWidth: 150 }}
            >
              <MenuItem value="caixa">Caixa</MenuItem>
              <MenuItem value="competencia">Competência</MenuItem>
            </TextField>
          </Tooltip>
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
        {t && (
          <Grid container spacing={1}>
            <Grid item xs={12} sm={4}>
              <div className={classes.cartao}>
                <div className={classes.rotulo}>Receitas</div>
                <div className={classes.valor} style={{ color: VERDE }}>
                  {formatMoney(t.receitas)}
                </div>
                {variacao(c?.variacaoReceitas, true)}
              </div>
            </Grid>
            <Grid item xs={12} sm={4}>
              <div className={classes.cartao}>
                <div className={classes.rotulo}>Despesas</div>
                <div className={classes.valor} style={{ color: VERMELHO }}>
                  {formatMoney(t.despesas)}
                </div>
                {/* Despesa subindo não é boa notícia — a seta troca de cor. */}
                {variacao(c?.variacaoDespesas, false)}
              </div>
            </Grid>
            <Grid item xs={12} sm={4}>
              <div className={classes.cartao}>
                <div className={classes.rotulo}>Resultado</div>
                <div
                  className={classes.valor}
                  style={{ color: t.resultado >= 0 ? VERDE : VERMELHO }}
                >
                  {formatMoney(t.resultado)}
                </div>
                {t.margem !== null && (
                  <div className={classes.percentual} style={{ width: "auto", textAlign: "left" }}>
                    margem {t.margem}%
                  </div>
                )}
                {variacao(c?.variacaoResultado, true)}
              </div>
            </Grid>
          </Grid>
        )}

        {dados && grupo("Receitas por categoria", dados.receitas, VERDE)}
        {dados && grupo("Despesas por categoria", dados.despesas, VERMELHO)}

        {dados && (
          <div className={classes.nota}>
            Comparando com {formatDate(dados.periodoAnterior?.de)} a{" "}
            {formatDate(dados.periodoAnterior?.ate)} — mesma duração do período
            escolhido, não o mês anterior inteiro.
            <br />
            {dados.regime === "caixa"
              ? "Regime de caixa: conta o que foi efetivamente pago e recebido."
              : "Regime de competência: conta o que venceu no período, pago ou não."}{" "}
            Este relatório agrupa os lançamentos do Caixa; não é um DRE contábil
            (sem CMV, deduções, impostos ou depreciação).
          </div>
        )}
      </Paper>
    </MainContainer>
  );
};

export default Dre;
