import React, { useCallback, useEffect, useMemo, useState } from "react";

import Grid from "@material-ui/core/Grid";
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
import useMediaQuery from "@material-ui/core/useMediaQuery";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import Title from "../../components/Title";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import api from "../../services/api";
import toastError from "../../errors/toastError";

/*
 * Relatório de vendedores, dia a dia (2026-09-24). Os números saem do
 * servidor (`RelatorioDeVendedoresService`) — aqui só se soma a equipe e se
 * desenha. A tabela de cima é o período inteiro por vendedor; a de baixo, o
 * dia a dia da equipe ou do vendedor escolhido.
 */

const useStyles = makeStyles((theme) => ({
  mainPaper: {
    flex: 1,
    padding: theme.spacing(1.5),
    [theme.breakpoints.down("xs")]: { padding: theme.spacing(1) },
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  secao: { margin: theme.spacing(1, 0, 1), fontWeight: 700 },
  nota: {
    fontSize: "0.78rem",
    color: theme.palette.text.secondary,
    marginTop: theme.spacing(1.5),
    lineHeight: 1.5,
  },
  aviso: {
    padding: theme.spacing(1.5),
    marginBottom: theme.spacing(1.5),
    border: `1px solid ${theme.palette.borda}`,
    borderLeft: "3px solid #E0A100",
    borderRadius: 6,
    fontSize: "0.85rem",
    color: theme.palette.text.secondary,
  },
  linhaClicavel: { cursor: "pointer" },
  selecionada: { backgroundColor: theme.palette.type === "light" ? "rgba(104,46,227,0.07)" : "rgba(167,139,250,0.10)" },
  num: { fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" },
  /*
   * Tabela larga (11 colunas) rola para o lado DENTRO do papel, com a
   * primeira coluna fixa — sem ela, rolando para ver a conversão, some o nome
   * de quem é a linha.
   */
  rolagem: {
    overflowX: "auto",
    // No tablet a tabela rola para o lado: título em uma linha só, em vez de
    // "Moveu / p/ / fechado" empilhado em três. No computador ele pode quebrar
    // em duas — é o que faz as 11 colunas caberem sem rolagem.
    [theme.breakpoints.down("sm")]: { "& th": { whiteSpace: "nowrap" } },
    // O padrão da tabela é 24px à direita de cada célula: em 11 colunas isso
    // sozinho custava ~260px e fazia a tabela rolar até num monitor de 1440.
    "& th, & td": { paddingLeft: 10, paddingRight: 10 },
    "& th:first-child, & td:first-child": {
      position: "sticky",
      left: 0,
      zIndex: 1,
      backgroundColor: theme.palette.background.paper,
      whiteSpace: "nowrap",
    },
  },
  acoes: {
    display: "flex",
    gap: 8,
    justifyContent: "flex-end",
    flexWrap: "wrap",
    [theme.breakpoints.down("sm")]: { justifyContent: "flex-start", marginTop: theme.spacing(1) },
    [theme.breakpoints.down("xs")]: { "& > *": { flex: "1 1 140px" } },
  },
  // No celular cada linha vira um cartão: 11 colunas não cabem em 375px, e
  // rolar uma tabela para o lado com o dedo é pior do que ler de cima a baixo.
  cartao: {
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 8,
    padding: theme.spacing(1.25),
    marginBottom: theme.spacing(1),
  },
  cartaoTitulo: {
    fontWeight: 700,
    fontSize: "0.9rem",
    marginBottom: theme.spacing(0.75),
    display: "flex",
    justifyContent: "space-between",
  },
  cartaoGrade: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    columnGap: theme.spacing(1.5),
    rowGap: 4,
    fontSize: "0.8rem",
  },
  cartaoItem: {
    display: "flex",
    justifyContent: "space-between",
    gap: 6,
    color: theme.palette.text.secondary,
    "& b": { color: theme.palette.text.primary, fontVariantNumeric: "tabular-nums" },
  },
}));

const formatBRL = (v) =>
  Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const hoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const diasAtras = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const diaCurto = (dia) => {
  const [a, m, d] = dia.split("-").map(Number);
  const dt = new Date(a, m - 1, d);
  return dt.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
};

const COLUNAS = [
  { key: "movimentacoes", rotulo: "Movimentações", dica: "Cards que a pessoa arrastou de uma coluna para outra no Kanban." },
  { key: "fechamentos", rotulo: "Moveu p/ fechado", dica: "Movimentações cujo destino foi a coluna de fechamento do funil." },
  { key: "ligacoes", rotulo: "Cliques em ligar", dica: "Cliques no botão do telefone (número enviado ao celular) e no Ligar agora. Registrado desde 24/09/2026." },
  { key: "atendidas", rotulo: "Ligações atendidas", dica: "Ligações feitas pelo botão Ligar agora em que o cliente atendeu. Ligação digitada direto no MicroSIP não entra." },
  { key: "taxaAtendimento", rotulo: "Taxa de atendimento", pct: true, nulo: true, dica: "Ligações atendidas ÷ ligações feitas pelo Ligar agora." },
  { key: "tempoFalado", rotulo: "Tempo falado", tempo: true, dica: "Soma da duração real das ligações atendidas." },
  { key: "tempoMedio", rotulo: "Tempo médio", tempo: true, nulo: true, dica: "Tempo falado ÷ ligações atendidas." },
  { key: "vendas", rotulo: "Vendas", dica: "Card com valor na coluna de fechamento, contado no dia em que entrou nela — a mesma regra dos Relatórios e das Metas." },
  { key: "vendasDeLigacao", rotulo: "Vendas de ligação", dica: "Vendas marcadas como \"Ligação\" na pergunta \"Como a venda foi feita?\", que aparece quando o card entra na coluna de fechamento." },
  { key: "vendasSemOrigem", rotulo: "Sem origem", dica: "Vendas em que ninguém respondeu como a venda foi feita. Dá para responder depois em Detalhes do card." },
  { key: "valor", rotulo: "Valor vendido", dinheiro: true },
  { key: "ticketMedio", rotulo: "Ticket médio", dinheiro: true, nulo: true },
  { key: "atendimentos", rotulo: "Atendimentos", dica: "Atendimentos distintos em que a pessoa escreveu pelo painel ou agiu (aceitou, moveu, finalizou…)." },
  { key: "conversao", rotulo: "Conversão", pct: true, nulo: true, dica: "Vendas ÷ atendimentos." },
];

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

const formatar = (col, valor) => {
  if (valor === null || valor === undefined) return "—";
  if (col.tempo) return formatarTempo(valor);
  if (col.dinheiro) return formatBRL(valor);
  if (col.pct) return `${String(valor).replace(".", ",")}%`;
  return valor;
};

const Cartao = ({ titulo, numeros, onClick, selecionado }) => {
  const classes = useStyles();
  return (
    <div
      className={`${classes.cartao} ${onClick ? classes.linhaClicavel : ""} ${selecionado ? classes.selecionada : ""}`}
      onClick={onClick}
    >
      <div className={classes.cartaoTitulo}>
        <span>{titulo}</span>
        <span>{formatBRL(numeros?.valor)}</span>
      </div>
      <div className={classes.cartaoGrade}>
        {COLUNAS.filter((c) => c.key !== "valor").map((c) => (
          <div key={c.key} className={classes.cartaoItem}>
            <span>{c.rotulo}</span>
            <b>{formatar(c, numeros?.[c.key])}</b>
          </div>
        ))}
      </div>
    </div>
  );
};

const Celula = ({ col, valor }) => {
  const classes = useStyles();
  const texto = formatar(col, valor);
  return (
    <TableCell align="right" className={classes.num}>
      {texto}
    </TableCell>
  );
};

const Cabecalho = ({ primeira }) => (
  <TableHead>
    <TableRow>
      <TableCell>{primeira}</TableCell>
      {COLUNAS.map((c) => (
        <TableCell key={c.key} align="right">
          {c.dica ? (
            <Tooltip title={c.dica}>
              <span style={{ borderBottom: "1px dotted currentColor" }}>{c.rotulo}</span>
            </Tooltip>
          ) : (
            c.rotulo
          )}
        </TableCell>
      ))}
    </TableRow>
  </TableHead>
);

// Soma a equipe e recalcula as razões — somar percentuais não dá a
// conversão da equipe.
const somar = (lista) => {
  const t = { movimentacoes: 0, fechamentos: 0, ligacoes: 0, vendas: 0, vendasDeLigacao: 0, vendasSemOrigem: 0, valor: 0, valorDeLigacao: 0, atendimentos: 0, ligacoesCrm: 0, atendidas: 0, tempoFalado: 0 };
  lista.forEach((n) => Object.keys(t).forEach((k) => { t[k] += Number(n?.[k]) || 0; }));
  return {
    ...t,
    ticketMedio: t.vendas ? t.valor / t.vendas : null,
    conversao: t.atendimentos ? Math.round((t.vendas / t.atendimentos) * 1000) / 10 : null,
    taxaAtendimento: t.ligacoesCrm ? Math.round((t.atendidas / t.ligacoesCrm) * 1000) / 10 : null,
    tempoMedio: t.atendidas ? Math.round(t.tempoFalado / t.atendidas) : null,
  };
};

const SellersReport = () => {
  const classes = useStyles();
  const celular = useMediaQuery((theme) => theme.breakpoints.down("xs"));
  const [de, setDe] = useState(diasAtras(6));
  const [ate, setAte] = useState(hoje());
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(false);
  const [vendedor, setVendedor] = useState("todos");

  const carregar = useCallback(async () => {
    if (!de || !ate || de > ate) return;
    setCarregando(true);
    try {
      const { data } = await api.get("/reports/sellers", { params: { dateFrom: de, dateTo: ate } });
      setDados(data);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, [de, ate]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const vendedores = dados?.vendedores || [];
  const escolhido = vendedores.find((v) => String(v.userId) === String(vendedor));

  // Quem não fez nada no período vai para o fim, mas continua na lista: a
  // linha zerada também responde ("não trabalhou no CRM").
  const ordenados = useMemo(
    () =>
      [...vendedores].sort(
        (a, b) => b.total.valor - a.total.valor || b.total.atendimentos - a.total.atendimentos || a.name.localeCompare(b.name)
      ),
    [vendedores]
  );

  const porDia = (dados?.dias || []).map((dia) => ({
    dia,
    n: escolhido ? escolhido.dias[dia] : somar(vendedores.map((v) => v.dias[dia])),
  }));

  return (
    <MainContainer>
      <MainHeader>
        <Grid style={{ width: "99.6%" }} container alignItems="center">
          <Grid xs={12} md={5} item>
            <Title subtitle="O que cada vendedor fez no CRM, dia a dia">Relatório de vendedores</Title>
          </Grid>
          <Grid xs={12} md={7} item>
            <div className={classes.acoes}>
              <TextField type="date" size="small" variant="outlined" label="De" value={de}
                onChange={(e) => setDe(e.target.value)} InputLabelProps={{ shrink: true }} />
              <TextField type="date" size="small" variant="outlined" label="Até" value={ate}
                onChange={(e) => setAte(e.target.value)} InputLabelProps={{ shrink: true }} />
              <TextField select size="small" variant="outlined" label="Dia a dia de" value={vendedor}
                onChange={(e) => setVendedor(e.target.value)} style={{ minWidth: 200 }}>
                <MenuItem value="todos">Toda a equipe</MenuItem>
                {ordenados.map((v) => (
                  <MenuItem key={v.userId} value={String(v.userId)}>{v.name}</MenuItem>
                ))}
              </TextField>
            </div>
          </Grid>
        </Grid>
      </MainHeader>

      <Paper className={classes.mainPaper} variant="outlined">
        {dados && !dados.colunaDeFechamentoConfigurada && (
          <div className={classes.aviso}>
            Nenhum funil desta empresa tem <b>coluna de fechamento</b> configurada.
            Sem ela, vendas e "moveu p/ fechado" ficam zerados — venda é o card
            com valor que entra nessa coluna. Escolha a coluna em{" "}
            <b>Kanban › ícone de configurações (ao lado da busca) › Coluna de
            fechamento</b>, ou em <b>Kanban › Funis</b>.
          </div>
        )}

        <Typography className={classes.secao}>Período, por vendedor</Typography>
        {celular ? (
          carregando ? null : (
            <>
              {ordenados.map((v) => (
                <Cartao
                  key={v.userId}
                  titulo={v.name}
                  numeros={v.total}
                  selecionado={String(v.userId) === String(vendedor)}
                  onClick={() => setVendedor(String(v.userId))}
                />
              ))}
              {ordenados.length > 1 && (
                <Cartao titulo="Equipe" numeros={somar(vendedores.map((v) => v.total))} />
              )}
            </>
          )
        ) : (
          <div className={classes.rolagem}>
            <Table size="small">
              <Cabecalho primeira="Vendedor" />
              <TableBody>
                {carregando ? (
                  <TableRowSkeleton columns={COLUNAS.length + 1} rows={4} />
                ) : (
                  <>
                    {ordenados.map((v) => (
                      <TableRow
                        key={v.userId}
                        hover
                        className={`${classes.linhaClicavel} ${String(v.userId) === String(vendedor) ? classes.selecionada : ""}`}
                        onClick={() => setVendedor(String(v.userId))}
                      >
                        <TableCell>{v.name}</TableCell>
                        {COLUNAS.map((c) => <Celula key={c.key} col={c} valor={v.total[c.key]} />)}
                      </TableRow>
                    ))}
                    {ordenados.length > 1 && (
                      <TableRow>
                        <TableCell><b>Equipe</b></TableCell>
                        {COLUNAS.map((c) => (
                          <Celula key={c.key} col={c} valor={somar(vendedores.map((v) => v.total))[c.key]} />
                        ))}
                      </TableRow>
                    )}
                  </>
                )}
              </TableBody>
            </Table>
          </div>
        )}

        <Typography className={classes.secao} style={{ marginTop: 24 }}>
          Dia a dia — {escolhido ? escolhido.name : "toda a equipe"}
        </Typography>
        {celular ? (
          carregando ? null : (
            porDia.map(({ dia, n }) => <Cartao key={dia} titulo={diaCurto(dia)} numeros={n} />)
          )
        ) : (
          <div className={classes.rolagem}>
            <Table size="small">
              <Cabecalho primeira="Dia" />
              <TableBody>
                {carregando ? (
                  <TableRowSkeleton columns={COLUNAS.length + 1} rows={5} />
                ) : (
                  porDia.map(({ dia, n }) => (
                    <TableRow key={dia}>
                      <TableCell style={{ whiteSpace: "nowrap" }}>{diaCurto(dia)}</TableCell>
                      {COLUNAS.map((c) => <Celula key={c.key} col={c} valor={n?.[c.key]} />)}
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        )}

        {dados?.semVendedor?.vendas > 0 && (
          <Typography className={classes.nota}>
            Mais {formatBRL(dados.semVendedor.valor)} em {dados.semVendedor.vendas} venda
            {dados.semVendedor.vendas === 1 ? "" : "s"} <b>sem vendedor</b> — fora das linhas
            acima. A venda é creditada a quem moveu o card para a coluna de fechamento;
            fica sem vendedor a que foi fechada pela API, por uma automação, ou antes de
            25/09/2026 pelo lançamento do valor (naquele caminho o autor não era gravado).
          </Typography>
        )}
        <Typography className={classes.nota}>
          Na visão da equipe, a conversão de cada dia soma os atendimentos de cada pessoa: o
          mesmo atendimento tocado por duas pessoas conta duas vezes. Quem responde pelo
          celular não aparece em "Atendimentos" (a mensagem do aparelho não diz quem
          respondeu). Cliques em ligar são registrados desde 24/09/2026; "vendas de ligação" é o
          que quem fechou respondeu em "Como a venda foi feita?".
        </Typography>
      </Paper>
    </MainContainer>
  );
};

export default SellersReport;
