import React, { useEffect, useState } from "react";
import moment from "moment";
import Paper from "@material-ui/core/Paper";
import Typography from "@material-ui/core/Typography";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import { makeStyles } from "@material-ui/core/styles";
import SentimentSatisfiedOutlinedIcon from "@material-ui/icons/SentimentSatisfiedOutlined";

import api from "../../services/api";

const useStyles = makeStyles((theme) => ({
  paper: {
    padding: theme.spacing(2),
    marginBottom: theme.spacing(2),
    borderRadius: 14,
    border: `1px solid ${theme.palette.borda}`,
    backgroundColor: theme.palette.superficie,
  },
  titulo: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    fontWeight: 700,
    fontSize: 15,
    color: theme.palette.tinta,
  },
  subtitulo: {
    fontSize: 12,
    color: theme.palette.tintaSuave,
    marginBottom: theme.spacing(2),
  },
  numeros: {
    display: "flex",
    flexWrap: "wrap",
    gap: theme.spacing(4),
    marginBottom: theme.spacing(2),
  },
  valor: { fontSize: 23, fontWeight: 700, color: theme.palette.tinta, lineHeight: 1.1 },
  rotulo: { fontSize: 12, fontWeight: 600, color: theme.palette.tintaSuave },
  barraLinha: { display: "flex", alignItems: "center", gap: 8, fontSize: 12, marginBottom: 4 },
  barraFundo: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    backgroundColor: theme.palette.superficie2,
    overflow: "hidden",
  },
  barra: { height: "100%", backgroundColor: theme.palette.primary.main },
}));

const ROTULOS = { 5: "Excelente", 4: "Bom", 3: "Regular", 2: "Ruim", 1: "Péssimo" };

const virgula = (n, casas = 1) =>
  n === null || n === undefined ? "—" : Number(n).toFixed(casas).replace(".", ",");

/**
 * A pesquisa de satisfação no período dos Relatórios.
 *
 * Só aparece quando alguma pesquisa saiu no período: numa empresa que não usa
 * a pesquisa, um bloco de zeros seria ruído no meio do relatório.
 *
 * A taxa de resposta vai ao lado da média de propósito — uma média de 4,8
 * sobre 5 respostas não diz o mesmo que sobre 200.
 */
export default function Satisfaction({ dateFrom, dateTo }) {
  const classes = useStyles();
  const [dados, setDados] = useState(null);

  useEffect(() => {
    let vivo = true;
    // Sem período escolhido, a pesquisa inteira: ela começa em 20/10/2026.
    const de = dateFrom || "2026-10-01";
    const ate = dateTo || moment().format("YYYY-MM-DD");

    api
      .get("/reports/satisfaction", { params: { dateFrom: de, dateTo: ate } })
      .then(({ data }) => vivo && setDados(data))
      .catch(() => vivo && setDados(null));

    return () => {
      vivo = false;
    };
  }, [dateFrom, dateTo]);

  const entrega = dados?.entrega;
  if (!dados || (!dados.enviadas && !entrega?.enviadas)) return null;

  const maior = Math.max(1, ...Object.values(dados.distribuicao || {}));

  return (
    <>
    {dados.enviadas > 0 && (
    <Paper className={classes.paper} elevation={0}>
      <Typography className={classes.titulo} component="h2">
        <SentimentSatisfiedOutlinedIcon fontSize="small" color="primary" />
        Pesquisa de satisfação
      </Typography>
      <Typography className={classes.subtitulo}>
        Enviadas ao finalizar um atendimento, no período. Nota de 1 a 5.
      </Typography>

      <div className={classes.numeros}>
        <div>
          <div className={classes.valor}>{virgula(dados.media, 2)}</div>
          <div className={classes.rotulo}>Nota média</div>
        </div>
        <div>
          <div className={classes.valor}>
            {dados.satisfeitos === null ? "—" : `${virgula(dados.satisfeitos)}%`}
          </div>
          <div className={classes.rotulo}>Satisfeitos (nota 4 ou 5)</div>
        </div>
        <div>
          <div className={classes.valor}>
            {dados.respondidas} de {dados.enviadas}
          </div>
          <div className={classes.rotulo}>
            Responderam
            {dados.taxaDeResposta !== null && ` (${virgula(dados.taxaDeResposta)}%)`}
          </div>
        </div>
      </div>

      {dados.respondidas > 0 &&
        [5, 4, 3, 2, 1].map((n) => (
          <div key={n} className={classes.barraLinha}>
            <span style={{ width: 90 }}>
              {n} - {ROTULOS[n]}
            </span>
            <div className={classes.barraFundo}>
              <div
                className={classes.barra}
                style={{ width: `${(dados.distribuicao[n] / maior) * 100}%` }}
              />
            </div>
            <span style={{ width: 32, textAlign: "right" }}>
              {dados.distribuicao[n]}
            </span>
          </div>
        ))}

      {dados.porAtendente.length > 0 && (
        <Table size="small" style={{ marginTop: 16 }}>
          <TableHead>
            <TableRow>
              <TableCell>Atendente</TableCell>
              <TableCell align="right">Enviadas</TableCell>
              <TableCell align="right">Respondidas</TableCell>
              <TableCell align="right">Nota média</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {dados.porAtendente.map((l) => (
              <TableRow key={l.userId ?? "sem"}>
                <TableCell>{l.userName || "FixIA (sem atendente)"}</TableCell>
                <TableCell align="right">{l.enviadas}</TableCell>
                <TableCell align="right">{l.respondidas}</TableCell>
                <TableCell align="right">{virgula(l.media, 2)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Paper>
    )}
    {entrega?.enviadas > 0 && <PesquisaDaEntrega entrega={entrega} classes={classes} />}
    </>
  );
}

/**
 * A pesquisa da ENTREGA (coluna do Kanban, antes do pedido de avaliação no
 * Google). Escala própria — Excelente / Boa / Pode melhorar —, por isso fora
 * da média de 1 a 5 do bloco de cima.
 */
function PesquisaDaEntrega({ entrega, classes }) {
  const linhas = [
    { rotulo: "Excelente", valor: entrega.excelente },
    { rotulo: "Boa", valor: entrega.boa },
    { rotulo: "Pode melhorar", valor: entrega.podeMelhorar },
  ];
  const maior = Math.max(1, ...linhas.map((l) => l.valor));

  return (
    <Paper className={classes.paper} elevation={0}>
      <Typography className={classes.titulo} component="h2">
        <SentimentSatisfiedOutlinedIcon fontSize="small" color="primary" />
        Pesquisa da entrega (antes do Google)
      </Typography>
      <Typography className={classes.subtitulo}>
        Enviada pela automação da coluna no período. "Pode melhorar" vai para o
        Suporte.
      </Typography>

      <div className={classes.numeros}>
        <div>
          <div className={classes.valor}>
            {entrega.respondidas} de {entrega.enviadas}
          </div>
          <div className={classes.rotulo}>
            Responderam
            {entrega.taxaDeResposta !== null &&
              ` (${virgula(entrega.taxaDeResposta)}%)`}
          </div>
        </div>
        <div>
          <div className={classes.valor}>{entrega.linksDoGoogle}</div>
          <div className={classes.rotulo}>Receberam o link do Google</div>
        </div>
        <div>
          <div className={classes.valor}>{entrega.podeMelhorar}</div>
          <div className={classes.rotulo}>Foram para o Suporte</div>
        </div>
      </div>

      {entrega.respondidas > 0 &&
        linhas.map((l) => (
          <div key={l.rotulo} className={classes.barraLinha}>
            <span style={{ width: 110 }}>{l.rotulo}</span>
            <div className={classes.barraFundo}>
              <div
                className={classes.barra}
                style={{ width: `${(l.valor / maior) * 100}%` }}
              />
            </div>
            <span style={{ width: 32, textAlign: "right" }}>{l.valor}</span>
          </div>
        ))}
    </Paper>
  );
}
