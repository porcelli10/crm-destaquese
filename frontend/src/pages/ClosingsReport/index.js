import React, { useCallback, useEffect, useState } from "react";
import { useHistory } from "react-router-dom";

import Grid from "@material-ui/core/Grid";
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

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import Title from "../../components/Title";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import api from "../../services/api";
import toastError from "../../errors/toastError";
import { rotuloDoCanal } from "../../components/SaleChannelDialog";
import { rotuloDoTipo } from "../../hooks/useTipoDoValor";

/*
 * Fechamentos do mês (2026-10-26): quem entrou numa coluna de fechamento,
 * quando, com que valor — e onde o card está hoje.
 *
 * É o número que o relatório de vendas não dava: lá a venda só conta enquanto
 * o card ESTÁ na coluna de fechamento, e quem leva o cliente fechado para o
 * funil de clientes ativos via a venda sumir. Aqui a data vem da linha do
 * tempo (a primeira entrada do card na coluna, por funil), que não se perde
 * quando o card anda. Os números saem do servidor (`FechamentosDoMesService`);
 * a tela só desenha.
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
    gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))",
    gap: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
  },
  cartao: {
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 8,
    padding: theme.spacing(1.5),
  },
  cartaoTitulo: {
    fontSize: "0.8rem",
    textTransform: "uppercase",
    letterSpacing: 0.4,
    color: theme.palette.text.secondary,
    marginBottom: 4,
  },
  cartaoValor: { fontSize: "1.4rem", fontWeight: 700, fontVariantNumeric: "tabular-nums" },
  cartaoLinha: {
    display: "flex",
    justifyContent: "space-between",
    fontSize: "0.8rem",
    color: theme.palette.text.secondary,
    "& b": { color: theme.palette.text.primary, fontVariantNumeric: "tabular-nums" },
  },
  num: { fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" },
  rolagem: {
    overflowX: "auto",
    "& th, & td": { paddingLeft: 10, paddingRight: 10, whiteSpace: "nowrap" },
  },
  linhaClicavel: { cursor: "pointer" },
  faltando: { color: "#B7791F", fontWeight: 600 },
  nota: {
    fontSize: "0.78rem",
    color: theme.palette.text.secondary,
    marginTop: theme.spacing(1.5),
    lineHeight: 1.5,
  },
}));

const formatBRL = (v) =>
  Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const mesAtual = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 7);

const diaCurto = (dia) => {
  const [a, m, d] = String(dia).split("-").map(Number);
  return new Date(a, m - 1, d).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
};

const Cartao = ({ titulo, total, tipoLigado }) => {
  const classes = useStyles();
  return (
    <div className={classes.cartao}>
      <div className={classes.cartaoTitulo}>{titulo}</div>
      <div className={classes.cartaoValor}>{formatBRL(total.valor)}</div>
      <div className={classes.cartaoLinha}>
        <span>Fechamentos</span>
        <b>{total.fechamentos}</b>
      </div>
      {tipoLigado && (
        <>
          <div className={classes.cartaoLinha}>
            <span>Mensalidades</span>
            <b>{formatBRL(total.mensal)}</b>
          </div>
          <div className={classes.cartaoLinha}>
            <span>Pagamento único</span>
            <b>{formatBRL(total.unico)}</b>
          </div>
        </>
      )}
      {total.semValor > 0 && (
        <div className={classes.cartaoLinha}>
          <span>Sem valor</span>
          <b className={classes.faltando}>{total.semValor}</b>
        </div>
      )}
      {tipoLigado && total.semTipo > 0 && (
        <div className={classes.cartaoLinha}>
          <span>Sem tipo</span>
          <b className={classes.faltando}>{total.semTipo}</b>
        </div>
      )}
    </div>
  );
};

const ClosingsReport = () => {
  const classes = useStyles();
  const history = useHistory();
  const [mes, setMes] = useState(mesAtual());
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(false);

  const carregar = useCallback(async () => {
    if (!/^\d{4}-\d{2}$/.test(mes)) return;
    setCarregando(true);
    try {
      const { data } = await api.get("/reports/closings", { params: { month: mes } });
      setDados(data);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, [mes]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const tipoLigado = !!dados?.tipoDoValorLigado;
  const fechamentos = dados?.fechamentos || [];
  const colunas = 7 + (tipoLigado ? 1 : 0);

  return (
    <MainContainer>
      <MainHeader>
        <Grid style={{ width: "99.6%" }} container alignItems="center">
          <Grid xs={12} md={7} item>
            <Title subtitle="Quem entrou na coluna de fechamento no mês, com valor — mesmo que o card já tenha mudado de funil">
              Fechamentos
            </Title>
          </Grid>
          <Grid xs={12} md={5} item style={{ display: "flex", justifyContent: "flex-end" }}>
            <TextField
              type="month"
              size="small"
              variant="outlined"
              label="Mês"
              value={mes}
              onChange={(e) => setMes(e.target.value)}
              inputProps={{ max: mesAtual() }}
              InputLabelProps={{ shrink: true }}
            />
          </Grid>
        </Grid>
      </MainHeader>

      <Paper className={classes.mainPaper} variant="outlined">
        {dados && !dados.colunaDeFechamentoConfigurada && (
          <div className={classes.aviso}>
            Nenhum funil desta empresa tem <b>coluna de fechamento</b> configurada.
            Marque-a em <b>Kanban › Funis</b> ou em Editar coluna › "Esta coluna
            significa: Fechado". Sem ela não há o que contar aqui.
          </div>
        )}

        {dados && (
          <div className={classes.cartoes}>
            <Cartao titulo="Todos os funis" total={dados.total} tipoLigado={tipoLigado} />
            {dados.porFunil.map((f) => (
              <Cartao
                key={String(f.pipeline.id)}
                titulo={f.pipeline.name || "Sem funil"}
                total={f}
                tipoLigado={tipoLigado}
              />
            ))}
          </div>
        )}

        {dados && (dados.total.semValor > 0 || (tipoLigado && dados.total.semTipo > 0)) && (
          <div className={classes.aviso}>
            {dados.total.semValor > 0 && (
              <>
                <b>{dados.total.semValor}</b> {dados.total.semValor === 1 ? "fechamento" : "fechamentos"} sem
                valor lançado.{" "}
              </>
            )}
            {tipoLigado && dados.total.semTipo > 0 && (
              <>
                <b>{dados.total.semTipo}</b> com valor e sem dizer se é mensalidade ou pagamento único.{" "}
              </>
            )}
            Abra o card (clique na linha) e complete — o número do mês só fica certo com isso.
          </div>
        )}

        <Typography className={classes.secao}>Fechamentos do mês, um a um</Typography>
        <div className={classes.rolagem}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Dia</TableCell>
                <TableCell>Cliente</TableCell>
                <TableCell>Funil</TableCell>
                <TableCell>Coluna de fechamento</TableCell>
                <TableCell>
                  <Tooltip title="Onde o card está agora. Vazio = saiu do quadro.">
                    <span style={{ borderBottom: "1px dotted currentColor" }}>Hoje em</span>
                  </Tooltip>
                </TableCell>
                <TableCell align="right">Valor</TableCell>
                {tipoLigado && <TableCell>Tipo</TableCell>}
                <TableCell>Quem fechou</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {carregando ? (
                <TableRowSkeleton columns={colunas} rows={5} />
              ) : fechamentos.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={colunas} style={{ color: "#888" }}>
                    Nenhum fechamento neste mês.
                  </TableCell>
                </TableRow>
              ) : (
                fechamentos.map((f) => (
                  <TableRow
                    key={`${f.ticketId}-${f.pipeline.id}`}
                    hover
                    className={classes.linhaClicavel}
                    onClick={() => f.uuid && history.push(`/tickets/${f.uuid}`)}
                  >
                    <TableCell className={classes.num}>{diaCurto(f.dia)}</TableCell>
                    <TableCell>
                      {f.nome || f.numero || `#${f.ticketId}`}
                      {f.saleChannel && (
                        <span style={{ color: "#888", fontSize: 12 }}> · {rotuloDoCanal(f.saleChannel)}</span>
                      )}
                    </TableCell>
                    <TableCell>{f.pipeline.name || "—"}</TableCell>
                    <TableCell>{f.coluna.name || "—"}</TableCell>
                    <TableCell>{f.colunaAtual?.name || "—"}</TableCell>
                    <TableCell align="right" className={`${classes.num} ${f.value > 0 ? "" : classes.faltando}`}>
                      {f.value > 0 ? formatBRL(f.value) : "sem valor"}
                    </TableCell>
                    {tipoLigado && (
                      <TableCell className={f.value > 0 && !f.valueKind ? classes.faltando : ""}>
                        {rotuloDoTipo(f.valueKind) || (f.value > 0 ? "sem tipo" : "—")}
                      </TableCell>
                    )}
                    <TableCell>{f.vendedor?.name || "—"}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        <Typography className={classes.nota}>
          Um fechamento é a <b>primeira</b> vez que o card entra numa coluna de fechamento de cada
          funil — sair e voltar não conta de novo, e o mesmo cliente pode fechar em dois funis
          (ex.: Aquisição e Recuperação). A data vem da linha do tempo do atendimento, por isso o
          card continua aqui mesmo depois de ir para outro funil. O valor é o do card hoje:
          corrigiu, vale no mês do fechamento. O relatório de Vendas e as Metas continuam
          contando só o card que <i>está</i> na coluna de fechamento.
        </Typography>
      </Paper>
    </MainContainer>
  );
};

export default ClosingsReport;
