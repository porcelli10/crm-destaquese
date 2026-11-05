import React, { useCallback, useEffect, useState } from "react";
import { useHistory } from "react-router-dom";

import { makeStyles } from "@material-ui/core/styles";
import Button from "@material-ui/core/Button";
import MenuItem from "@material-ui/core/MenuItem";
import Paper from "@material-ui/core/Paper";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TablePagination from "@material-ui/core/TablePagination";
import TableRow from "@material-ui/core/TableRow";
import TextField from "@material-ui/core/TextField";
import Typography from "@material-ui/core/Typography";
import ArchiveOutlinedIcon from "@material-ui/icons/ArchiveOutlined";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import Title from "../../components/Title";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import EmptyState from "../../components/EmptyState";
import toastError from "../../errors/toastError";
import api from "../../services/api";

/*
 * Notas fiscais de serviço da empresa (Fase 4 da NFS-e). Só admin — o
 * backend recusa os outros.
 *
 * O período corta pela data de EMISSÃO, no dia civil do Brasil. O resumo do
 * topo vem do servidor sobre o mesmo filtro da tabela.
 */

const useStyles = makeStyles((theme) => ({
  filtros: {
    display: "flex",
    flexWrap: "wrap",
    gap: theme.spacing(1.5),
    alignItems: "center",
    marginBottom: theme.spacing(2),
  },
  resumo: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
    gap: theme.spacing(1.5),
    marginBottom: theme.spacing(2),
  },
  cartao: {
    padding: theme.spacing(1.5),
    background: theme.palette.superficie,
  },
  valor: { fontSize: 20, fontWeight: 700, color: theme.palette.tinta },
  rotulo: { color: theme.palette.tintaSuave, fontSize: 12 },
  papel: { overflowX: "auto", background: theme.palette.superficie },
  linhaClicavel: { cursor: "pointer" },
}));

const formatMoney = (v) =>
  Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const SITUACAO = {
  autorizada: { rotulo: "Autorizada", cor: "#2E7D32" },
  cancelada: { rotulo: "Cancelada", cor: "#757575" },
  rejeitada: { rotulo: "Rejeitada", cor: "#C62828" },
  processando: { rotulo: "Sem resposta", cor: "#B26A00" },
};

/** Primeiro e último dia do mês corrente, no formato AAAA-MM-DD. */
const mesCorrente = () => {
  const hoje = new Date(Date.now() - 3 * 3600 * 1000);
  const ano = hoje.getUTCFullYear();
  const mes = String(hoje.getUTCMonth() + 1).padStart(2, "0");
  const ultimo = new Date(Date.UTC(ano, hoje.getUTCMonth() + 1, 0)).getUTCDate();
  return { de: `${ano}-${mes}-01`, ate: `${ano}-${mes}-${String(ultimo).padStart(2, "0")}` };
};

const NotasFiscais = () => {
  const classes = useStyles();
  const history = useHistory();

  const [filtro, setFiltro] = useState({ ...mesCorrente(), status: "", ambiente: "" });
  const [pagina, setPagina] = useState(1);
  const [dados, setDados] = useState(null);
  const [carregando, setCarregando] = useState(true);
  const [baixando, setBaixando] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const { data } = await api.get("/nfse", { params: { ...filtro, pagina } });
      setDados(data);
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, [filtro, pagina]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  const mudar = (campo) => (e) => {
    setPagina(1);
    setFiltro((atual) => ({ ...atual, [campo]: e.target.value }));
  };

  const baixarZip = async () => {
    setBaixando(true);
    try {
      const resposta = await api.get("/nfse-xmls", {
        params: { de: filtro.de, ate: filtro.ate, ambiente: filtro.ambiente },
        responseType: "blob",
      });
      const disposicao = resposta.headers["content-disposition"] || "";
      const nome = (disposicao.match(/filename="([^"]+)"/) || [])[1] || "notas-fiscais.zip";
      const url = URL.createObjectURL(resposta.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = nome;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      // Erro em resposta blob chega como Blob: lê o texto para mostrar o motivo.
      if (err?.response?.data instanceof Blob) {
        try {
          const texto = await err.response.data.text();
          err.response.data = JSON.parse(texto);
        } catch {
          // segue com o erro como veio
        }
      }
      toastError(err);
    } finally {
      setBaixando(false);
    }
  };

  const resumo = dados?.resumo || {};
  const notas = dados?.notas || [];
  const COLUNAS = 8;

  return (
    <MainContainer>
      <MainHeader>
        <Title subtitle="NFS-e emitidas pelas ordens de serviço">Notas fiscais</Title>
        <MainHeaderButtonsWrapper>
          <Button
            variant="outlined"
            color="primary"
            startIcon={<ArchiveOutlinedIcon />}
            onClick={baixarZip}
            disabled={baixando}
          >
            {baixando ? "Gerando..." : "Baixar XMLs do período"}
          </Button>
        </MainHeaderButtonsWrapper>
      </MainHeader>

      <div className={classes.filtros}>
        <TextField
          type="date"
          label="De"
          size="small"
          variant="outlined"
          InputLabelProps={{ shrink: true }}
          value={filtro.de}
          onChange={mudar("de")}
          inputProps={{ max: filtro.ate || undefined }}
        />
        <TextField
          type="date"
          label="Até"
          size="small"
          variant="outlined"
          InputLabelProps={{ shrink: true }}
          value={filtro.ate}
          onChange={mudar("ate")}
          inputProps={{ min: filtro.de || undefined }}
        />
        <TextField
          select
          label="Situação"
          size="small"
          variant="outlined"
          value={filtro.status}
          onChange={mudar("status")}
          style={{ minWidth: 170 }}
        >
          <MenuItem value="">Todas</MenuItem>
          {Object.entries(SITUACAO).map(([valor, s]) => (
            <MenuItem key={valor} value={valor}>
              {s.rotulo}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          label="Ambiente"
          size="small"
          variant="outlined"
          value={filtro.ambiente}
          onChange={mudar("ambiente")}
          style={{ minWidth: 170 }}
        >
          <MenuItem value="">Todos</MenuItem>
          <MenuItem value="producao">Produção</MenuItem>
          <MenuItem value="homologacao">Homologação (teste)</MenuItem>
        </TextField>
      </div>

      <div className={classes.resumo}>
        {["autorizada", "cancelada", "rejeitada", "processando"].map((s) => (
          <Paper key={s} className={classes.cartao} variant="outlined">
            <Typography className={classes.rotulo}>{SITUACAO[s].rotulo}</Typography>
            <Typography className={classes.valor}>{resumo[s]?.quantidade || 0}</Typography>
            {s === "autorizada" && (
              <Typography className={classes.rotulo}>
                {formatMoney(resumo[s]?.valor)} em serviço
              </Typography>
            )}
          </Paper>
        ))}
      </div>

      <Paper className={classes.papel} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Emissão</TableCell>
              <TableCell>NFS-e</TableCell>
              <TableCell>DPS</TableCell>
              <TableCell>O.S.</TableCell>
              <TableCell>Cliente</TableCell>
              <TableCell align="right">Valor</TableCell>
              <TableCell>Situação</TableCell>
              <TableCell>Ambiente</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {carregando && <TableRowSkeleton columns={COLUNAS} />}
            {!carregando && !notas.length && (
              <EmptyState
                colSpan={COLUNAS}
                title="Nenhuma nota neste período"
                description="As notas são emitidas pela própria O.S., no quadro “Nota fiscal de serviço”."
              />
            )}
            {!carregando &&
              notas.map((n) => {
                const s = SITUACAO[n.status] || { rotulo: n.status, cor: "#555" };
                return (
                  <TableRow
                    key={n.id}
                    hover
                    className={n.osNumero ? classes.linhaClicavel : undefined}
                    onClick={() => n.serviceOrderId && history.push(`/service-orders?os=${n.serviceOrderId}`)}
                  >
                    <TableCell>{new Date(n.createdAt).toLocaleString("pt-BR")}</TableCell>
                    <TableCell>{n.numeroNfse || "—"}</TableCell>
                    <TableCell>
                      {n.serie}/{n.numeroDps}
                    </TableCell>
                    <TableCell>{n.osNumero ? String(n.osNumero).padStart(4, "0") : "—"}</TableCell>
                    <TableCell>{n.tomadorNome || "—"}</TableCell>
                    <TableCell align="right">{formatMoney(n.valorServico)}</TableCell>
                    <TableCell>
                      <span style={{ color: s.cor, fontWeight: 600 }}>{s.rotulo}</span>
                      {n.motivo && n.status !== "autorizada" && (
                        <Typography variant="caption" component="div" style={{ maxWidth: 320 }}>
                          {n.motivo}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell>{n.ambiente === "producao" ? "Produção" : "Homologação"}</TableCell>
                  </TableRow>
                );
              })}
          </TableBody>
        </Table>
      </Paper>
      {dados && dados.total > dados.porPagina && (
        <TablePagination
          component="div"
          count={dados.total}
          page={pagina - 1}
          rowsPerPage={dados.porPagina}
          rowsPerPageOptions={[dados.porPagina]}
          onPageChange={(_, p) => setPagina(p + 1)}
          onChangePage={(_, p) => setPagina(p + 1)}
          labelDisplayedRows={({ from, to, count }) => `${from}–${to} de ${count}`}
        />
      )}
    </MainContainer>
  );
};

export default NotasFiscais;
