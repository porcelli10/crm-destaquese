import React, { useCallback, useEffect, useState } from "react";

import { makeStyles } from "@material-ui/core/styles";
import MenuItem from "@material-ui/core/MenuItem";
import Paper from "@material-ui/core/Paper";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";

import api from "../../services/api";
import toastError from "../../errors/toastError";

const useStyles = makeStyles((theme) => ({
  bloco: { padding: theme.spacing(1), marginBottom: theme.spacing(2) },
  cabecalho: {
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: theme.spacing(2),
    padding: theme.spacing(1, 1, 0, 1),
  },
  titulo: { fontWeight: 700, fontSize: "0.95rem", color: theme.palette.tinta },
  explicacao: {
    fontSize: "0.8125rem",
    color: theme.palette.tintaSuave,
    marginTop: 2,
  },
  cartoes: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
    gap: theme.spacing(1.5),
    padding: theme.spacing(1.5, 1, 1, 1),
  },
  cartao: {
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 6,
    padding: theme.spacing(1.25, 1.5),
    background: theme.palette.superficie2,
  },
  numero: { fontSize: "1.5rem", fontWeight: 700, color: theme.palette.tinta, lineHeight: 1.2 },
  rotulo: { fontSize: "0.75rem", color: theme.palette.tintaSuave, marginTop: 2 },
  secao: {
    fontSize: "0.8rem",
    fontWeight: 700,
    color: theme.palette.tinta,
    padding: theme.spacing(1, 1, 0.5, 1),
  },
  nota: {
    fontSize: "0.75rem",
    color: theme.palette.tintaSuave,
    padding: theme.spacing(0.5, 1, 1, 1),
    lineHeight: 1.5,
  },
}));

const PERIODOS = [
  { value: "7d", label: "Últimos 7 dias" },
  { value: "30d", label: "Últimos 30 dias" },
  { value: "mes", label: "Este mês" },
  { value: "mes-anterior", label: "Mês anterior" },
  { value: "90d", label: "Últimos 90 dias" },
];

const pct = (v) => (v === null || v === undefined ? "—" : `${String(v).replace(".", ",")}%`);

/**
 * O funil da landing: quantos clicaram, quantos viraram conversa e de onde
 * vieram os atendimentos do período.
 *
 * Existe para responder "o Google diz 500 e o CRM conta 197": a diferença se
 * parte em quem clicou e não escreveu, e quem escreveu e o CRM não reconheceu.
 * O clique é contado no dia em que foi dado e o atendimento no dia em que
 * abriu — quem clicou no último dia e escreve amanhã aparece como "sem
 * conversa" por enquanto, e a nota da tela avisa isso.
 */
const FunilDeCliques = () => {
  const classes = useStyles();
  const [periodo, setPeriodo] = useState("30d");
  const [dados, setDados] = useState(null);

  const carregar = useCallback(async () => {
    try {
      const { data } = await api.get("/lead-origins/clicks", { params: { periodo } });
      setDados(data);
    } catch (err) {
      toastError(err);
    }
  }, [periodo]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const c = dados?.cliques;
  const a = dados?.atendimentos;

  return (
    <Paper className={classes.bloco} variant="outlined">
      <div className={classes.cabecalho}>
        <div>
          <Typography className={classes.titulo}>Funil da landing</Typography>
          <Typography className={classes.explicacao}>
            Cliques registrados pelo código da landing, quantos viraram conversa e de onde
            vieram os atendimentos do período.
          </Typography>
        </div>
        <TextField
          select
          size="small"
          variant="outlined"
          value={periodo}
          onChange={(e) => setPeriodo(e.target.value)}
          style={{ minWidth: 170 }}
          inputProps={{ "aria-label": "Período do funil" }}
        >
          {PERIODOS.map((p) => (
            <MenuItem key={p.value} value={p.value}>
              {p.label}
            </MenuItem>
          ))}
        </TextField>
      </div>

      {c && (
        <>
          <div className={classes.cartoes}>
            <div className={classes.cartao}>
              <div className={classes.numero}>{c.total}</div>
              <div className={classes.rotulo}>cliques registrados</div>
            </div>
            <div className={classes.cartao}>
              <div className={classes.numero}>{c.comConversa}</div>
              <div className={classes.rotulo}>viraram conversa ({pct(c.taxaDeConversa)})</div>
            </div>
            <div className={classes.cartao}>
              <div className={classes.numero}>{c.semConversa}</div>
              <div className={classes.rotulo}>clicaram e não escreveram</div>
            </div>
            <div className={classes.cartao}>
              <div className={classes.numero}>{c.comGclid}</div>
              <div className={classes.rotulo}>com gclid (voltam ao Google)</div>
            </div>
          </div>

          {c.total === 0 && (
            <Typography className={classes.nota}>
              Nenhum clique registrado neste período. O registro começou em 14/10/2026; antes
              disso os cliques ficavam só no Redis e não eram contados. Se a landing já tem o
              código instalado e este número não sobe, confira o trecho na tela de instalação.
            </Typography>
          )}

          <Typography className={classes.secao}>
            De onde vieram os {a.total} atendimentos do período
          </Typography>
          <Table size="small">
            <TableBody>
              <TableRow>
                <TableCell>Pelo clique da landing (com gclid)</TableCell>
                <TableCell align="right">{a.viaClique}</TableCell>
              </TableRow>
              <TableRow>
                <TableCell>Anúncio da Meta</TableCell>
                <TableCell align="right">{a.metaAnuncio}</TableCell>
              </TableRow>
              <TableRow>
                <TableCell>Google só pela frase (sem gclid, não volta ao Google)</TableCell>
                <TableCell align="right">{a.googlePelaFrase}</TableCell>
              </TableRow>
              <TableRow>
                <TableCell>Outra origem confirmada</TableCell>
                <TableCell align="right">{a.outraOrigem}</TableCell>
              </TableRow>
              <TableRow>
                <TableCell>Sem origem (apagou o texto ou veio por outro caminho)</TableCell>
                <TableCell align="right">{a.semOrigem}</TableCell>
              </TableRow>
            </TableBody>
          </Table>

          {dados.porCampanha.length > 0 && (
            <>
              <Typography className={classes.secao}>Cliques por campanha</Typography>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Campanha (utm_campaign)</TableCell>
                    <TableCell align="right">Cliques</TableCell>
                    <TableCell align="right">Viraram conversa</TableCell>
                    <TableCell align="right">Taxa</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {dados.porCampanha.map((p) => (
                    <TableRow key={p.campanha}>
                      <TableCell>{p.campanha}</TableCell>
                      <TableCell align="right">{p.cliques}</TableCell>
                      <TableCell align="right">{p.conversas}</TableCell>
                      <TableCell align="right">{pct(p.taxaDeConversa)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </>
          )}

          <Typography className={classes.nota}>
            O clique é contado no dia em que foi dado e o atendimento no dia em que abriu: quem
            clicou no último dia e escreve depois aparece como &quot;não escreveu&quot; por
            enquanto. O Google conta cliques no botão; o CRM só vê quem enviou a mensagem.
          </Typography>
        </>
      )}
    </Paper>
  );
};

export default FunilDeCliques;
