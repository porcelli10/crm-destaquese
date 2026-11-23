import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useHistory } from "react-router-dom";

import Chip from "@material-ui/core/Chip";
import Grid from "@material-ui/core/Grid";
import IconButton from "@material-ui/core/IconButton";
import MenuItem from "@material-ui/core/MenuItem";
import Paper from "@material-ui/core/Paper";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";
import ThumbUpAltOutlined from "@material-ui/icons/ThumbUpAltOutlined";
import ThumbDownAltOutlined from "@material-ui/icons/ThumbDownAltOutlined";
import UndoOutlined from "@material-ui/icons/UndoOutlined";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import Title from "../../components/Title";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import api from "../../services/api";
import toastError from "../../errors/toastError";

/*
 * Orçamentos (2026-11-23): os orçamentos enviados pelo Kanban no período e o
 * retorno de cada um — aprovado, recusado, respondeu sem decidir, ou nenhum
 * retorno. Os números saem do servidor (`OrcamentosEnviadosService`); a tela
 * só desenha e filtra a lista.
 */

const useStyles = makeStyles((theme) => ({
  mainPaper: {
    flex: 1,
    padding: theme.spacing(1.5),
    [theme.breakpoints.down("xs")]: { padding: theme.spacing(1) },
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  secao: { margin: theme.spacing(2, 0, 1), fontWeight: 700 },
  aviso: {
    padding: theme.spacing(1.5),
    marginBottom: theme.spacing(1.5),
    border: `1px solid ${theme.palette.borda}`,
    borderLeft: "3px solid #E0A100",
    borderRadius: 6,
    fontSize: "0.85rem",
    color: theme.palette.text.secondary,
  },
  cartoes: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
    gap: theme.spacing(1.5),
    marginBottom: theme.spacing(1),
  },
  cartao: {
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 8,
    padding: theme.spacing(1.5),
  },
  cartaoClicavel: { cursor: "pointer", "&:hover": { borderColor: theme.palette.primary.main } },
  cartaoAtivo: { borderColor: theme.palette.primary.main, boxShadow: `inset 0 0 0 1px ${theme.palette.primary.main}` },
  cartaoTitulo: {
    fontSize: "0.75rem",
    textTransform: "uppercase",
    letterSpacing: 0.4,
    color: theme.palette.text.secondary,
    marginBottom: 4,
  },
  cartaoValor: { fontSize: "1.5rem", fontWeight: 700, fontVariantNumeric: "tabular-nums" },
  cartaoSub: { fontSize: "0.78rem", color: theme.palette.text.secondary, marginTop: 2 },
  faixas: { display: "flex", flexWrap: "wrap", gap: theme.spacing(1), marginBottom: theme.spacing(1) },
  num: { fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" },
  rolagem: {
    overflowX: "auto",
    "& th, & td": { paddingLeft: 10, paddingRight: 10, whiteSpace: "nowrap" },
  },
  linhaClicavel: { cursor: "pointer" },
  acoes: { whiteSpace: "nowrap", "& .MuiIconButton-root": { padding: 5 } },
  esperaLonga: { color: "#C53030", fontWeight: 600 },
  fraco: { color: theme.palette.text.secondary, fontSize: 12 },
  nota: {
    fontSize: "0.78rem",
    color: theme.palette.text.secondary,
    marginTop: theme.spacing(1.5),
    lineHeight: 1.5,
  },
}));

const SITUACOES = {
  sem_retorno: { rotulo: "Sem retorno", cor: "#C53030" },
  respondeu: { rotulo: "Respondeu, sem decidir", cor: "#B7791F" },
  aprovado: { rotulo: "Aprovado", cor: "#2F855A" },
  recusado: { rotulo: "Recusado", cor: "#718096" },
};

const FONTES = { manual: "marcado à mão", coluna: "pela coluna do Kanban", motivo: "pelo motivo da finalização", conversa: "pela conversa" };

const FAIXAS = [
  ["ate1d", "Até 1 dia"],
  ["de1a3d", "1 a 3 dias"],
  ["de3a7d", "3 a 7 dias"],
  ["mais7d", "Mais de 7 dias"],
];

const PERIODOS = [
  ["7d", "Últimos 7 dias"],
  ["14d", "Últimos 14 dias"],
  ["30d", "Últimos 30 dias"],
  ["90d", "Últimos 90 dias"],
  ["mes", "Este mês"],
  ["mes-anterior", "Mês anterior"],
];

const formatBRL = (v) =>
  Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const quando = (iso) =>
  iso
    ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
    : "—";

const ha = (iso) => {
  if (!iso) return "—";
  const h = (Date.now() - new Date(iso).getTime()) / 3600000;
  if (h < 1) return "menos de 1 h";
  if (h < 48) return `${Math.floor(h)} h`;
  return `${Math.floor(h / 24)} dias`;
};

const horas = (h) => {
  if (h === null || h === undefined) return "—";
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${h.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} h`;
  return `${(h / 24).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} dias`;
};

const pctTxt = (v) => (v === null || v === undefined ? "—" : `${v.toLocaleString("pt-BR")}%`);

const BudgetsReport = () => {
  const classes = useStyles();
  const history = useHistory();
  const [periodo, setPeriodo] = useState("30d");
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [filtro, setFiltro] = useState("sem_retorno");
  const [faixa, setFaixa] = useState(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const { data } = await api.get("/reports/budgets", { params: { periodo } });
      setDados(data);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, [periodo]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const r = dados?.resumo;
  const lista = useMemo(() => {
    const todos = dados?.orcamentos || [];
    return todos.filter(
      (o) => (filtro === "todos" || o.situacao === filtro) && (!faixa || o.faixa === faixa)
    );
  }, [dados, filtro, faixa]);

  const [salvando, setSalvando] = useState(null);

  /*
   * Marca à mão (ou limpa) e recarrega: os cartões e a lista saem do servidor,
   * e recalcular aqui seria uma segunda régua. A marcação não move o card.
   */
  const marcar = async (o, decisao) => {
    setSalvando(o.ticketId);
    try {
      await api.post(`/reports/budgets/${o.ticketId}/decision`, { decisao });
      await carregar();
    } catch (err) {
      toastError(err);
    } finally {
      setSalvando(null);
    }
  };

  const escolher = (s) => {
    setFiltro(s);
    setFaixa(null);
  };

  const Cartao = ({ situacao, titulo, valor, sub }) => (
    <div
      className={`${classes.cartao} ${situacao ? classes.cartaoClicavel : ""} ${
        situacao && filtro === situacao ? classes.cartaoAtivo : ""
      }`}
      onClick={situacao ? () => escolher(situacao) : undefined}
      role={situacao ? "button" : undefined}
      tabIndex={situacao ? 0 : undefined}
      onKeyDown={situacao ? (e) => e.key === "Enter" && escolher(situacao) : undefined}
    >
      <div className={classes.cartaoTitulo}>{titulo}</div>
      <div className={classes.cartaoValor} style={situacao ? { color: SITUACOES[situacao]?.cor } : undefined}>
        {valor}
      </div>
      {sub && <div className={classes.cartaoSub}>{sub}</div>}
    </div>
  );

  const colunasTabela = 8;

  return (
    <MainContainer>
      <MainHeader>
        <Grid style={{ width: "99.6%" }} container alignItems="center">
          <Grid xs={12} md={8} item>
            <Title subtitle="Orçamentos enviados pelo Kanban e o retorno de cada um: aprovado, recusado ou sem resposta">
              Orçamentos
            </Title>
          </Grid>
          <Grid xs={12} md={4} item style={{ display: "flex", justifyContent: "flex-end" }}>
            <TextField
              select
              size="small"
              variant="outlined"
              label="Período"
              value={periodo}
              onChange={(e) => setPeriodo(e.target.value)}
              style={{ minWidth: 190 }}
            >
              {PERIODOS.map(([v, l]) => (
                <MenuItem key={v} value={v}>
                  {l}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
        </Grid>
      </MainHeader>

      <Paper className={classes.mainPaper} variant="outlined">
        {dados && dados.colunas.length === 0 && (
          <div className={classes.aviso}>
            Nenhuma coluna do Kanban foi reconhecida como <b>orçamento enviado</b>. Abra a coluna onde
            o orçamento espera o cliente e marque, em Editar coluna › "Esta coluna significa",{" "}
            <b>Orçamento enviado</b>.
          </div>
        )}

        {r && (
          <>
            <div className={classes.cartoes}>
              <Cartao
                situacao="todos"
                titulo="Enviados"
                valor={r.enviados}
                sub={r.valorOrcado > 0 ? `${formatBRL(r.valorOrcado)} orçados` : null}
              />
              <Cartao
                situacao="sem_retorno"
                titulo="Sem retorno"
                valor={r.semRetorno}
                sub={r.valorSemRetorno > 0 ? `${formatBRL(r.valorSemRetorno)} parados` : "o cliente não falou mais nada"}
              />
              <Cartao situacao="respondeu" titulo="Respondeu, sem decidir" valor={r.respondeu} sub="falou, mas não aprovou nem recusou" />
              <Cartao
                situacao="aprovado"
                titulo="Aprovados"
                valor={r.aprovados}
                sub={
                  r.aprovadosPelaConversa > 0
                    ? `${r.aprovadosPelaConversa} identificados pela conversa`
                    : r.valorAprovado > 0
                    ? formatBRL(r.valorAprovado)
                    : null
                }
              />
              <Cartao
                situacao="recusado"
                titulo="Recusados"
                valor={r.recusados}
                sub={r.recusadosPelaConversa > 0 ? `${r.recusadosPelaConversa} identificados pela conversa` : null}
              />
            </div>
            <div className={classes.cartoes}>
              <Cartao titulo="Taxa de retorno" valor={pctTxt(r.taxaDeRetorno)} sub="enviados em que o cliente respondeu ou decidiu" />
              <Cartao titulo="Taxa de aprovação" valor={pctTxt(r.taxaDeAprovacao)} sub="aprovados ÷ (aprovados + recusados)" />
              <Cartao
                titulo="Tempo até a resposta"
                valor={horas(r.medianaHorasAteResposta)}
                sub={r.amostraResposta ? `mediana de ${r.amostraResposta} respostas` : "nenhuma resposta ainda"}
              />
            </div>
          </>
        )}

        <Typography className={classes.secao}>
          {filtro === "todos" ? "Todos os orçamentos" : SITUACOES[filtro]?.rotulo}
          {lista.length ? ` (${lista.length})` : ""}
        </Typography>

        {filtro === "sem_retorno" && r && r.semRetorno > 0 && (
          <div className={classes.faixas}>
            <Chip
              size="small"
              label="Todos"
              color={!faixa ? "primary" : "default"}
              variant={!faixa ? "default" : "outlined"}
              onClick={() => setFaixa(null)}
            />
            {FAIXAS.map(([k, l]) => (
              <Chip
                key={k}
                size="small"
                label={`${l} · ${r.semRetornoPorFaixa[k]}`}
                color={faixa === k ? "primary" : "default"}
                variant={faixa === k ? "default" : "outlined"}
                onClick={() => setFaixa(k)}
              />
            ))}
          </div>
        )}

        <div className={classes.rolagem}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Enviado em</TableCell>
                <TableCell>Cliente</TableCell>
                <TableCell>Situação</TableCell>
                <TableCell>
                  <Tooltip title="Tempo desde o envio, para quem está sem retorno; tempo até a 1ª resposta, para quem respondeu.">
                    <span style={{ borderBottom: "1px dotted currentColor" }}>Espera</span>
                  </Tooltip>
                </TableCell>
                <TableCell>Coluna do orçamento</TableCell>
                <TableCell>
                  <Tooltip title="Onde o card está agora no Kanban.">
                    <span style={{ borderBottom: "1px dotted currentColor" }}>Hoje em</span>
                  </Tooltip>
                </TableCell>
                <TableCell align="right">Valor</TableCell>
                <TableCell align="center">Marcar</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {carregando && !dados ? (
                <TableRowSkeleton columns={colunasTabela} rows={5} />
              ) : lista.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={colunasTabela} style={{ color: "#888" }}>
                    {filtro === "sem_retorno"
                      ? "Nenhum orçamento sem retorno neste período."
                      : "Nenhum orçamento nesta situação no período."}
                  </TableCell>
                </TableRow>
              ) : (
                lista.map((o) => {
                  const sit = SITUACOES[o.situacao];
                  const esperandoMuito = o.situacao === "sem_retorno" && (o.faixa === "mais7d" || o.faixa === "de3a7d");
                  return (
                    <TableRow
                      key={`${o.ticketId}-${o.enviadoEm}`}
                      hover
                      className={classes.linhaClicavel}
                      onClick={() => o.uuid && history.push(`/tickets/${o.uuid}`)}
                    >
                      <TableCell className={classes.num}>{quando(o.enviadoEm)}</TableCell>
                      <TableCell>
                        {o.nome || o.numero || `#${o.ticketId}`}
                        {o.atendente && <div className={classes.fraco}>{o.atendente}</div>}
                      </TableCell>
                      <TableCell>
                        <span style={{ color: sit.cor, fontWeight: 600 }}>{sit.rotulo}</span>
                        {o.fonte && (
                          <div className={classes.fraco}>
                            {o.fonte === "manual" && o.marcadoPor ? `marcado por ${o.marcadoPor}` : FONTES[o.fonte]}
                          </div>
                        )}
                        {o.finalizado && o.situacao !== "aprovado" && o.situacao !== "recusado" && (
                          <div className={classes.fraco}>
                            atendimento finalizado{o.motivo ? ` · ${o.motivo}` : ""}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className={`${classes.num} ${esperandoMuito ? classes.esperaLonga : ""}`}>
                        {o.situacao === "sem_retorno"
                          ? `há ${ha(o.enviadoEm)}`
                          : o.primeiraRespostaEm
                          ? `respondeu em ${horas(
                              (new Date(o.primeiraRespostaEm) - new Date(o.enviadoEm)) / 3600000
                            )}`
                          : "—"}
                      </TableCell>
                      <TableCell>{o.coluna || "—"}</TableCell>
                      <TableCell>{o.colunaAtual || "—"}</TableCell>
                      <TableCell align="right" className={classes.num}>
                        {o.value > 0 ? formatBRL(o.value) : "—"}
                      </TableCell>
                      <TableCell align="center" className={classes.acoes} onClick={(e) => e.stopPropagation()}>
                        {o.situacao !== "aprovado" || o.fonte !== "manual" ? (
                          <Tooltip title="Marcar como aprovado">
                            <span>
                              <IconButton
                                size="small"
                                aria-label="Marcar como aprovado"
                                disabled={salvando === o.ticketId}
                                onClick={() => marcar(o, "aprovado")}
                                style={{ color: SITUACOES.aprovado.cor }}
                              >
                                <ThumbUpAltOutlined fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>
                        ) : null}
                        {o.situacao !== "recusado" || o.fonte !== "manual" ? (
                          <Tooltip title="Marcar como recusado">
                            <span>
                              <IconButton
                                size="small"
                                aria-label="Marcar como recusado"
                                disabled={salvando === o.ticketId}
                                onClick={() => marcar(o, "recusado")}
                                style={{ color: SITUACOES.sem_retorno.cor }}
                              >
                                <ThumbDownAltOutlined fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>
                        ) : null}
                        {o.fonte === "manual" && (
                          <Tooltip title="Desfazer a marcação (volta à leitura automática)">
                            <span>
                              <IconButton
                                size="small"
                                aria-label="Desfazer a marcação"
                                disabled={salvando === o.ticketId}
                                onClick={() => marcar(o, null)}
                              >
                                <UndoOutlined fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        {dados?.truncado && (
          <div className={classes.aviso} style={{ marginTop: 12 }}>
            A lista mostra os 1.000 primeiros. Escolha um período menor para ver todos.
          </div>
        )}

        <Typography className={classes.nota}>
          Um orçamento é a entrada do card numa coluna de orçamento
          {dados?.colunas?.length ? ` (${dados.colunas.join(", ")})` : ""}. Mover para "Recuperar
          orçamento" dentro de 30 dias continua sendo o mesmo orçamento. O retorno conta só o que
          veio <b>depois</b> do envio: aprovado é o card ir para uma coluna de fechamento ou de
          aprovado, o motivo de ganho ao finalizar, ou o cliente dizer na conversa que aprova
          ("pode fazer", "manda o pix"); recusado é coluna de perda, motivo de perda ou o cliente
          dizer que não quer. Para incluir uma coluna com outro nome, marque-a em Editar coluna ›
          "Esta coluna significa: Orçamento enviado". Clique na linha para abrir a conversa. Os
          botões de Marcar registram a decisão no atendimento (vence a leitura automática) e não
          movem o card nem disparam automação.
        </Typography>
      </Paper>
    </MainContainer>
  );
};

export default BudgetsReport;
