import React, { useCallback, useContext, useEffect, useState } from "react";
import { toast } from "react-toastify";

import Button from "@material-ui/core/Button";
import Grid from "@material-ui/core/Grid";
import LinearProgress from "@material-ui/core/LinearProgress";
import Paper from "@material-ui/core/Paper";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import Title from "../../components/Title";
import UserAvatar from "../../components/UserAvatar";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";

/*
 * Painel de metas do vendedor (2026-09-24).
 *
 * Venda é a mesma dos Relatórios — valor no card E o card na coluna de
 * fechamento do funil —, contada no mês em que o card ENTROU na coluna de
 * fechamento e creditada a quem ficou com a comissão (ou ao dono do
 * atendimento). Quem decide quem vê o quê é o servidor: o vendedor recebe só a
 * própria linha; o admin recebe todas e define as metas.
 */

const useStyles = makeStyles((theme) => ({
  mainPaper: {
    flex: 1,
    padding: theme.spacing(1.5),
    [theme.breakpoints.down("xs")]: { padding: theme.spacing(1) },
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  aviso: {
    padding: theme.spacing(1.5),
    marginBottom: theme.spacing(1.5),
    border: `1px solid ${theme.palette.borda}`,
    borderLeft: `3px solid #E0A100`,
    borderRadius: 6,
    fontSize: "0.85rem",
    color: theme.palette.text.secondary,
  },
  grade: {
    display: "grid",
    // `min(…, 100%)`: no celular a coluna cabe na tela em vez de exigir
    // 300px e alargar a página.
    gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))",
    gap: theme.spacing(1.5),
  },
  cartao: {
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 10,
    padding: theme.spacing(1.5),
    backgroundColor: theme.palette.superficie,
  },
  topo: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
    marginBottom: theme.spacing(1.5),
  },
  nome: { fontWeight: 700, fontSize: "0.95rem" },
  metrica: { marginBottom: theme.spacing(1.5) },
  linhaMetrica: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "baseline",
    fontSize: "0.8rem",
    marginBottom: 4,
    color: theme.palette.text.secondary,
  },
  numero: {
    fontSize: "1.05rem",
    fontWeight: 700,
    color: theme.palette.text.primary,
    fontVariantNumeric: "tabular-nums",
  },
  barra: { height: 8, borderRadius: 4 },
  ritmo: { fontSize: "0.72rem", marginTop: 4 },
  acoes: {
    display: "flex",
    gap: 8,
    justifyContent: "flex-end",
    flexWrap: "wrap",
    [theme.breakpoints.down("xs")]: {
      justifyContent: "stretch",
      marginTop: theme.spacing(1),
      "& > *": { flex: "1 1 140px" },
      // O mês ocupa a linha inteira: dividida com os botões, "setembro de
      // 2026" era cortado.
      "& > :first-child": { flexBasis: "100%" },
    },
  },
  campos: {
    display: "grid",
    // Dois por linha só quando cada campo tem pelo menos 150px; num cartão
    // estreito eles empilham, e o rótulo ("Agendamentos") não passa da borda.
    gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
    gap: theme.spacing(1),
  },
}));

const CAMPOS_DE_META = [
  { key: "valueTarget", rotulo: "Valor (R$)", passo: "0.01" },
  { key: "countTarget", rotulo: "Vendas", passo: 1 },
  { key: "callsTarget", rotulo: "Ligações", passo: 1 },
  { key: "schedulesTarget", rotulo: "Agendamentos", passo: 1 },
];

const formatBRL = (v) =>
  Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const mesAtual = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

/*
 * Quanto do mês já passou, de 0 a 1. Mês passado = 1, mês futuro = 0. É o que
 * transforma "40% da meta" em "no ritmo" ou "atrasado": 40% no dia 10 é bom,
 * no dia 28 não é.
 */
const fracaoDoMes = (mes) => {
  const [ano, m] = mes.split("-").map(Number);
  const inicio = new Date(ano, m - 1, 1).getTime();
  const fim = new Date(ano, m, 1).getTime();
  const agora = Date.now();
  if (agora <= inicio) return 0;
  if (agora >= fim) return 1;
  return (agora - inicio) / (fim - inicio);
};

// Segundos em "1h05", "3min12", "45s".
const formatarTempo = (seg) => {
  const s = Math.round(Number(seg) || 0);
  if (!s) return "0";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h}h${String(m).padStart(2, "0")}`;
  if (m) return `${m}min${String(s % 60).padStart(2, "0")}`;
  return `${s}s`;
};

const Metrica = ({ rotulo, feito, meta, formatar, fracao }) => {
  const classes = useStyles();
  const temMeta = meta !== null && meta !== undefined && Number(meta) > 0;
  const pct = temMeta ? (Number(feito) / Number(meta)) * 100 : null;

  let ritmo = null;
  if (temMeta && fracao > 0 && fracao < 1) {
    const esperado = fracao * 100;
    ritmo =
      pct >= esperado
        ? { texto: `No ritmo (esperado ${Math.round(esperado)}% até hoje)`, cor: "#159F5B" }
        : { texto: `Abaixo do ritmo (esperado ${Math.round(esperado)}% até hoje)`, cor: "#D97706" };
  }

  return (
    <div className={classes.metrica}>
      <div className={classes.linhaMetrica}>
        <span>{rotulo}</span>
        <span>
          <span className={classes.numero}>{formatar(feito)}</span>
          {temMeta ? ` de ${formatar(meta)}` : " · sem meta"}
        </span>
      </div>
      {temMeta && (
        <>
          <LinearProgress
            variant="determinate"
            value={Math.min(100, pct)}
            className={classes.barra}
            color={pct >= 100 ? "secondary" : "primary"}
          />
          <div className={classes.linhaMetrica} style={{ marginTop: 4, marginBottom: 0 }}>
            <span className={classes.ritmo} style={{ color: ritmo?.cor }}>
              {pct >= 100 ? "Meta batida" : ritmo?.texto || ""}
            </span>
            <span className={classes.ritmo}>{Math.round(pct)}%</span>
          </div>
        </>
      )}
    </div>
  );
};

const SalesGoals = () => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);
  const admin = user?.profile === "admin";

  const [mes, setMes] = useState(mesAtual());
  const [painel, setPainel] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [editando, setEditando] = useState(false);
  const [rascunho, setRascunho] = useState({});
  const [salvando, setSalvando] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const { data } = await api.get("/sales-goals", { params: { month: mes } });
      setPainel(data);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, [mes]);

  useEffect(() => {
    carregar();
    setEditando(false);
  }, [carregar]);

  const abrirEdicao = () => {
    const r = {};
    (painel?.vendedores || []).forEach((v) => {
      r[v.userId] = {
        valueTarget: v.valueTarget ?? "",
        countTarget: v.countTarget ?? "",
        callsTarget: v.callsTarget ?? "",
        schedulesTarget: v.schedulesTarget ?? "",
      };
    });
    setRascunho(r);
    setEditando(true);
  };

  const salvar = async () => {
    setSalvando(true);
    try {
      const goals = Object.entries(rascunho).map(([userId, m]) => ({
        userId: Number(userId),
        valueTarget: m.valueTarget,
        countTarget: m.countTarget,
        callsTarget: m.callsTarget,
        schedulesTarget: m.schedulesTarget,
      }));
      const { data } = await api.put("/sales-goals", { month: mes, goals });
      setPainel(data);
      setEditando(false);
      toast.success("Metas salvas.");
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(false);
    }
  };

  const vendedores = painel?.vendedores || [];
  const fracao = fracaoDoMes(mes);
  const totais = vendedores.reduce(
    (t, v) => ({ value: t.value + v.value, count: t.count + v.count }),
    { value: 0, count: 0 }
  );

  const subtitulo = admin
    ? `${formatBRL(totais.value)} em ${totais.count} venda${totais.count === 1 ? "" : "s"} no mês`
    : "Sua meta do mês e o quanto já foi fechado";

  return (
    <MainContainer>
      <MainHeader>
        <Grid style={{ width: "99.6%" }} container alignItems="center">
          <Grid xs={12} sm={6} item>
            <Title subtitle={subtitulo}>Metas</Title>
          </Grid>
          <Grid xs={12} sm={6} item>
            <div className={classes.acoes}>
              <TextField
                type="month"
                size="small"
                variant="outlined"
                label="Mês"
                value={mes}
                onChange={(e) => e.target.value && setMes(e.target.value)}
                InputLabelProps={{ shrink: true }}
              />
              {admin && !editando && (
                <Button variant="contained" color="primary" onClick={abrirEdicao} disabled={!painel}>
                  Definir metas
                </Button>
              )}
              {admin && editando && (
                <>
                  <Button variant="outlined" color="primary" onClick={() => setEditando(false)}>
                    Cancelar
                  </Button>
                  <Button variant="contained" color="primary" onClick={salvar} disabled={salvando}>
                    Salvar metas
                  </Button>
                </>
              )}
            </div>
          </Grid>
        </Grid>
      </MainHeader>

      <Paper className={classes.mainPaper} variant="outlined">
        {painel && !painel.colunaDeFechamentoConfigurada && (
          <div className={classes.aviso}>
            Nenhum funil desta empresa tem <b>coluna de fechamento</b> configurada.
            Sem ela nenhuma venda é contada — é a mesma regra dos Relatórios:
            venda é o card com valor que entra na coluna de fechamento. Escolha a
            coluna em{" "}
            <b>Kanban › ícone de configurações (ao lado da busca) › Coluna de
            fechamento</b>, ou em <b>Kanban › Funis</b>.
          </div>
        )}

        {!carregando && painel && vendedores.length === 0 && (
          <Typography variant="body2" color="textSecondary">
            Nenhum vendedor encontrado.
          </Typography>
        )}

        <div className={classes.grade}>
          {vendedores.map((v) => (
            <div key={v.userId} className={classes.cartao}>
              <div className={classes.topo}>
                <UserAvatar
                  user={{ id: v.userId, name: v.name, profilePicUrl: v.profilePicUrl }}
                  size={36}
                />
                <span className={classes.nome}>{v.name}</span>
              </div>

              {editando ? (
                <div className={classes.campos}>
                  {CAMPOS_DE_META.map((c) => (
                    <TextField
                      key={c.key}
                      label={c.rotulo}
                      type="number"
                      size="small"
                      variant="outlined"
                      value={rascunho[v.userId]?.[c.key] ?? ""}
                      onChange={(e) =>
                        setRascunho((r) => ({
                          ...r,
                          [v.userId]: { ...r[v.userId], [c.key]: e.target.value },
                        }))
                      }
                      inputProps={{ min: 0, step: c.passo }}
                    />
                  ))}
                </div>
              ) : (
                <>
                  <Metrica
                    rotulo="Valor vendido"
                    feito={v.value}
                    meta={v.valueTarget}
                    formatar={formatBRL}
                    fracao={fracao}
                  />
                  <Metrica
                    rotulo="Vendas"
                    feito={v.count}
                    meta={v.countTarget}
                    formatar={(n) => String(n)}
                    fracao={fracao}
                  />
                  <Metrica
                    rotulo="Ligações"
                    feito={v.calls}
                    meta={v.callsTarget}
                    formatar={(n) => String(n)}
                    fracao={fracao}
                  />
                  {/* Do "Ligar agora": atendidas e duração real somada. */}
                  <Typography
                    variant="caption"
                    color="textSecondary"
                    component="div"
                    style={{ marginTop: -4, marginBottom: 8 }}
                  >
                    Atendidas: <b>{v.answeredCalls || 0}</b> · Tempo falado:{" "}
                    <b>{formatarTempo(v.talkSeconds)}</b>
                    {v.answeredCalls > 0 &&
                      ` · média ${formatarTempo(v.talkSeconds / v.answeredCalls)}`}
                  </Typography>
                  <Metrica
                    rotulo="Agendamentos"
                    feito={v.schedules}
                    meta={v.schedulesTarget}
                    formatar={(n) => String(n)}
                    fracao={fracao}
                  />
                </>
              )}
            </div>
          ))}
        </div>

        {admin && painel?.semVendedor?.count > 0 && (
          <Typography variant="body2" color="textSecondary" style={{ marginTop: 12 }}>
            Mais {formatBRL(painel.semVendedor.value)} em {painel.semVendedor.count}{" "}
            venda{painel.semVendedor.count === 1 ? "" : "s"} sem vendedor (atendimento
            sem responsável, ou de usuário que não existe mais) — não entram na meta de
            ninguém.
          </Typography>
        )}

        {admin && editando && (
          <Typography variant="caption" color="textSecondary" component="p" style={{ marginTop: 12 }}>
            Deixe em branco para não ter meta naquele número. As metas valem só para
            o mês selecionado. Ligações contam os cliques no botão de ligar (desde
            24/09/2026); agendamentos contam os cards que a pessoa arrastou para a
            coluna "Agendado" — movimento feito por automação ou pelo agente de IA
            não entra na meta de ninguém.
          </Typography>
        )}
      </Paper>
    </MainContainer>
  );
};

export default SalesGoals;
