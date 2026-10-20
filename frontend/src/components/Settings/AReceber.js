import React, { useCallback, useEffect, useState } from "react";

import Box from "@material-ui/core/Box";
import Button from "@material-ui/core/Button";
import Chip from "@material-ui/core/Chip";
import MenuItem from "@material-ui/core/MenuItem";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import TablePagination from "@material-ui/core/TablePagination";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import AddOutlinedIcon from "@material-ui/icons/AddOutlined";
import SendOutlinedIcon from "@material-ui/icons/SendOutlined";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import TableRowSkeleton from "../TableRowSkeleton";
import ChargeModal from "../ChargeModal";
import ChargeMessageModal from "../ChargeMessageModal";
import NovaCobrancaModal from "../NovaCobrancaModal";

const useStyles = makeStyles((theme) => ({
  legenda: {
    fontSize: "0.8125rem",
    lineHeight: 1.5,
    color: theme.palette.tintaSuave,
    marginBottom: theme.spacing(2),
  },
  acoes: {
    display: "flex",
    gap: theme.spacing(1),
    flexWrap: "wrap",
    marginBottom: theme.spacing(2),
  },
  filtros: {
    display: "flex",
    gap: theme.spacing(2),
    flexWrap: "wrap",
    marginBottom: theme.spacing(2),
  },
  estreito: { minWidth: 160 },
  vencida: { color: "#B3261E", fontWeight: 600 },
  alcance: { marginRight: 4 },
}));

const dinheiro = (v) =>
  Number(v || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });

/**
 * `DATEONLY` partida na mão, sem passar por `Date`.
 *
 * `new Date("2026-08-06")` é meia-noite UTC; lido pelo fuso local a oeste, o
 * dia 6 vira 5. É a mesma armadilha já documentada no texto da cobrança e na
 * régua — e aqui ela apareceria como um vencimento errado na tela.
 */
const dataBr = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
};

const venceu = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  if (!m) return false;
  const hoje = new Date(Date.now() - 3 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  return `${m[1]}-${m[2]}-${m[3]}` < hoje;
};

/**
 * As contas a receber, com o botão de cobrar.
 *
 * ## Por que ela vive aqui e não só no Caixa
 *
 * O Caixa é o dinheiro da loja inteiro — receitas, despesas, DRE. Esta lista é
 * o recorte que a cobrança usa: o que está em aberto, quem é o cliente, por
 * onde dá para alcançá-lo e quantas vezes já foi cobrado. Mandar quem está
 * cobrando atravessar para outra tela e filtrar de novo é o atrito que faz a
 * cobrança não acontecer.
 *
 * A lista sai do MESMO `GET /finance` do Caixa — não há uma segunda consulta
 * com outra régua, que divergiria no dia em que uma das duas ganhasse um
 * filtro.
 */
const AReceber = () => {
  const classes = useStyles();

  const [entries, setEntries] = useState([]);
  const [situacao, setSituacao] = useState("aberto");
  const [busca, setBusca] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [pageNumber, setPageNumber] = useState(1);
  const [porPagina, setPorPagina] = useState(30);
  const [count, setCount] = useState(0);

  // Filtro ou tamanho novos voltam para a página 1.
  useEffect(() => {
    setPageNumber(1);
  }, [situacao, busca, porPagina]);

  const [cobrando, setCobrando] = useState(null);
  const [novaAberta, setNovaAberta] = useState(false);
  const [modeloAberto, setModeloAberto] = useState(false);

  const carregar = useCallback(async () => {
    setCarregando(true);

    try {
      const { data } = await api.get("/finance", {
        params: {
          type: "receita",
          situation: situacao || undefined,
          searchParam: busca || undefined,
          pageNumber,
          pageSize: porPagina,
        },
      });
      setEntries(data.entries || []);
      setCount(data.count || 0);
      if (!(data.entries || []).length && data.count > 0 && pageNumber > 1) {
        setPageNumber((p) => Math.max(1, p - 1));
      }
    } catch (err) {
      toastError(err);
    } finally {
      setCarregando(false);
    }
  }, [situacao, busca, pageNumber, porPagina]);

  useEffect(() => {
    const t = setTimeout(carregar, busca ? 500 : 0);
    return () => clearTimeout(t);
  }, [carregar, busca]);

  return (
    <Box>
      <Typography className={classes.legenda}>
        O que a loja tem a receber. Cobrar daqui usa os mesmos canais e o mesmo
        texto da régua — a diferença é que quem decide a hora é você.
      </Typography>

      <div className={classes.acoes}>
        <Button
          variant="contained"
          color="primary"
          onClick={() => setNovaAberta(true)}
        >
          Nova cobrança
        </Button>

        <Button
          variant="outlined"
          color="primary"
          startIcon={<SendOutlinedIcon />}
          onClick={() => setCobrando({})}
        >
          Cobrar sem lançar
        </Button>

        <Button
          variant="outlined"
          color="primary"
          startIcon={<AddOutlinedIcon />}
          onClick={() => setModeloAberto(true)}
        >
          Mensagem padrão
        </Button>
      </div>

      <div className={classes.filtros}>
        <TextField
          select
          size="small"
          variant="outlined"
          label="Situação"
          className={classes.estreito}
          value={situacao}
          onChange={(e) => setSituacao(e.target.value)}
        >
          <MenuItem value="aberto">Em aberto</MenuItem>
          <MenuItem value="vencido">Vencidas</MenuItem>
          <MenuItem value="pago">Pagas</MenuItem>
          <MenuItem value="">Todas</MenuItem>
        </TextField>

        <TextField
          size="small"
          variant="outlined"
          label="Buscar"
          placeholder="cliente ou descrição"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
      </div>

      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell>Cliente</TableCell>
            <TableCell>Descrição</TableCell>
            <TableCell align="right">Valor</TableCell>
            <TableCell>Vencimento</TableCell>
            <TableCell>Alcance</TableCell>
            <TableCell>Cobranças</TableCell>
            <TableCell align="center">Ação</TableCell>
          </TableRow>
        </TableHead>

        <TableBody>
          {carregando && <TableRowSkeleton columns={7} />}

          {!carregando &&
            entries.map((e) => {
              const semCliente = !e.contact;
              const atrasada = !e.paidAt && venceu(e.dueDate);

              return (
                <TableRow key={e.id}>
                  <TableCell>
                    {e.contact?.name || (
                      <Tooltip title="Sem cliente vinculado, a cobrança não tem para quem ir">
                        <span style={{ color: "#B3261E" }}>
                          sem cliente
                        </span>
                      </Tooltip>
                    )}
                  </TableCell>

                  <TableCell>{e.description || "—"}</TableCell>

                  <TableCell align="right">{dinheiro(e.amount)}</TableCell>

                  <TableCell className={atrasada ? classes.vencida : undefined}>
                    {dataBr(e.dueDate)}
                    {e.paidAt ? " (paga)" : ""}
                  </TableCell>

                  {/*
                    Por onde dá para alcançar este cliente. É a informação que
                    decide se vale clicar em Cobrar — e a que explica, ANTES do
                    clique, por que o e-mail não vai sair.
                  */}
                  <TableCell>
                    {e.contact?.number && (
                      <Chip
                        size="small"
                        variant="outlined"
                        className={classes.alcance}
                        label="WhatsApp/SMS"
                      />
                    )}
                    {e.contact?.email ? (
                      <Chip
                        size="small"
                        variant="outlined"
                        className={classes.alcance}
                        label="E-mail"
                      />
                    ) : (
                      !semCliente && (
                        <Tooltip title="Cadastre o e-mail para poder cobrar por ele">
                          <Chip
                            size="small"
                            variant="outlined"
                            className={classes.alcance}
                            label="sem e-mail"
                            style={{ opacity: 0.6 }}
                          />
                        </Tooltip>
                      )
                    )}
                  </TableCell>

                  <TableCell>
                    {e.chargeCount > 0 ? `${e.chargeCount}x` : "—"}
                  </TableCell>

                  <TableCell align="center">
                    {/* Cobrar o que já foi pago manda o cliente pagar de novo. */}
                    <Button
                      size="small"
                      color="primary"
                      disabled={Boolean(e.paidAt)}
                      onClick={() => setCobrando(e)}
                    >
                      Cobrar
                    </Button>
                  </TableCell>
                </TableRow>
              );
            })}

          {!carregando && !entries.length && (
            <TableRow>
              <TableCell colSpan={7}>
                <Typography className={classes.legenda}>
                  Nada a receber neste filtro. Use <strong>Nova cobrança</strong>{" "}
                  para registrar uma dívida — dá para cadastrar o cliente com
                  telefone e e-mail no mesmo formulário.
                </Typography>
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>

      {count > 0 && (
        <TablePagination
          component="div"
          count={count}
          page={pageNumber - 1}
          onChangePage={(e, novaPagina) => setPageNumber(novaPagina + 1)}
          rowsPerPage={porPagina}
          rowsPerPageOptions={[30, 50, 100]}
          onChangeRowsPerPage={(e) => setPorPagina(Number(e.target.value))}
          labelRowsPerPage="Por página:"
          labelDisplayedRows={({ from, to, count: total }) =>
            `${from}–${to} de ${total.toLocaleString("pt-BR")}`
          }
          backIconButtonProps={{ "aria-label": "Página anterior" }}
          nextIconButtonProps={{ "aria-label": "Próxima página" }}
        />
      )}

      <NovaCobrancaModal
        open={novaAberta}
        onClose={() => setNovaAberta(false)}
        onCriada={carregar}
      />

      <ChargeModal
        open={Boolean(cobrando)}
        entry={cobrando?.id ? cobrando : undefined}
        onClose={() => setCobrando(null)}
        onCharged={carregar}
      />

      <ChargeMessageModal
        open={modeloAberto}
        onClose={() => setModeloAberto(false)}
      />
    </Box>
  );
};

export default AReceber;
