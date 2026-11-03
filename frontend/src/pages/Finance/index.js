import React, { useState, useEffect, useCallback, useContext, useRef } from "react";
import { toast } from "react-toastify";

import { makeStyles } from "@material-ui/core/styles";
import Paper from "@material-ui/core/Paper";
import Button from "@material-ui/core/Button";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import TablePagination from "@material-ui/core/TablePagination";
import IconButton from "@material-ui/core/IconButton";
import TextField from "@material-ui/core/TextField";
import MenuItem from "@material-ui/core/MenuItem";
import Tooltip from "@material-ui/core/Tooltip";
import Grid from "@material-ui/core/Grid";
import Typography from "@material-ui/core/Typography";
import EditIcon from "@material-ui/icons/Edit";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import NotificationsActiveOutlinedIcon from "@material-ui/icons/NotificationsActiveOutlined";
import CheckCircleOutlineIcon from "@material-ui/icons/CheckCircleOutline";
import UndoIcon from "@material-ui/icons/UndoOutlined";
import AttachMoneyOutlinedIcon from "@material-ui/icons/AttachMoneyOutlined";
import LockOutlinedIcon from "@material-ui/icons/LockOutlined";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import Title from "../../components/Title";
import Tag from "../../components/Tag";
import EmptyState from "../../components/EmptyState";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import ChargeModal from "../../components/ChargeModal";
import ChargeMessageModal from "../../components/ChargeMessageModal";
import ConfirmationModal from "../../components/ConfirmationModal";
import FinancialEntryModal from "../../components/FinancialEntryModal";
import FechamentoDeCaixaModal from "../../components/FechamentoDeCaixaModal";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { AuthContext } from "../../context/Auth/AuthContext";
import {
  ENTRY_TYPES,
  SITUATIONS,
  formatMoney,
  formatDate,
  entrySituation,
  hojeISO,
  mesCorrente,
} from "../../helpers/finance";

const useStyles = makeStyles((theme) => ({
  mainPaper: {
    flex: 1,
    padding: theme.spacing(1),
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  filtros: {
    display: "flex",
    gap: theme.spacing(1),
    flexWrap: "wrap",
    alignItems: "center",
    marginBottom: theme.spacing(1),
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
  dica: {
    fontSize: "0.6875rem",
    color: theme.palette.tintaFraca,
    marginTop: 2,
  },
  resumo: {
    marginBottom: theme.spacing(1.5),
  },
  valorLinha: {
    fontVariantNumeric: "tabular-nums",
    fontWeight: 600,
  },
}));

const VERDE = "#16A34A";
const VERMELHO = "#DC2626";
const LARANJA = "#F97316";

const OPCOES_POR_PAGINA = [30, 50, 100];

const Finance = () => {
  const classes = useStyles();
  const { user } = useContext(AuthContext);

  const periodo = mesCorrente();

  const [entries, setEntries] = useState([]);
  const [resumo, setResumo] = useState(null);
  const [loading, setLoading] = useState(false);
  const [type, setType] = useState("");
  const [situation, setSituation] = useState("");
  const [dateFrom, setDateFrom] = useState(periodo.from);
  const [dateTo, setDateTo] = useState(periodo.to);
  const [modalOpen, setModalOpen] = useState(false);
  const [editando, setEditando] = useState(null);
  const [excluindo, setExcluindo] = useState(null);
  const [cobrando, setCobrando] = useState(null);
  const [cobrancaAvulsa, setCobrancaAvulsa] = useState(false);
  const [modeloAberto, setModeloAberto] = useState(false);
  const [fechamentoAberto, setFechamentoAberto] = useState(false);
  const [pageNumber, setPageNumber] = useState(1);
  const [porPagina, setPorPagina] = useState(OPCOES_POR_PAGINA[0]);
  const [count, setCount] = useState(0);
  const paperRef = useRef(null);

  /*
   * Mudar o filtro ou o tamanho volta para a página 1: a página 3 de um
   * filtro não é a página 3 do outro, e ficar nela mostraria vazio.
   */
  useEffect(() => {
    setPageNumber(1);
  }, [type, situation, dateFrom, dateTo, porPagina]);

  const params = useCallback(
    () => ({
      type: type || undefined,
      situation: situation || undefined,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
    }),
    [type, situation, dateFrom, dateTo]
  );

  const carregar = useCallback(async () => {
    setLoading(true);
    try {
      /*
       * Lista e resumo saem do MESMO filtro, no mesmo instante. Buscar um e
       * depois o outro deixaria os números do topo discordando da tabela
       * embaixo se alguém lançasse algo no meio.
       */
      const [lista, totais] = await Promise.all([
        api.get("/finance", {
          params: { ...params(), pageNumber, pageSize: porPagina },
        }),
        api.get("/finance/summary", { params: params() }),
      ]);
      const total = lista.data.count || 0;
      setEntries(lista.data.entries || []);
      setCount(total);
      setResumo(totais.data);

      // Página que ficou além do fim (excluiu o último da última página).
      if (!(lista.data.entries || []).length && total > 0 && pageNumber > 1) {
        setPageNumber((p) => Math.max(1, p - 1));
      }
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  }, [params, pageNumber, porPagina]);

  useEffect(() => {
    const t = setTimeout(carregar, 300);
    return () => clearTimeout(t);
  }, [carregar]);

  const baixar = async (entry) => {
    try {
      await api.put(`/finance/${entry.id}/settle`, {
        paidAt: entry.paidAt ? null : hojeISO(),
      });
      toast.success(entry.paidAt ? "Pagamento desfeito." : "Baixa registrada.");
      await carregar();
    } catch (err) {
      toastError(err);
    }
  };

  const excluir = async (entry) => {
    try {
      await api.delete(`/finance/${entry.id}`);
      toast.success("Lançamento removido.");
      await carregar();
    } catch (err) {
      toastError(err);
    }
    setExcluindo(null);
  };

  const cartao = (rotulo, valor, cor, dica) => (
    <Grid item xs={6} md={3}>
      <div className={classes.cartao}>
        <div className={classes.rotulo}>{rotulo}</div>
        <div className={classes.valor} style={{ color: cor }}>
          {formatMoney(valor)}
        </div>
        {dica && <div className={classes.dica}>{dica}</div>}
      </div>
    </Grid>
  );

  return (
    <MainContainer>
      <FinancialEntryModal
        open={modalOpen}
        entry={editando}
        onClose={() => {
          setModalOpen(false);
          setEditando(null);
        }}
        onSaved={carregar}
      />

      <ChargeModal
        open={Boolean(cobrando)}
        entry={cobrando}
        onClose={() => setCobrando(null)}
        onCharged={carregar}
      />

      {/* Avulsa: escolhe o cliente e o valor na hora, sem precisar criar o
          lançamento antes pelo "Novo lançamento". */}
      <ChargeModal
        open={cobrancaAvulsa}
        onClose={() => setCobrancaAvulsa(false)}
        onCharged={carregar}
      />

      <FechamentoDeCaixaModal
        open={fechamentoAberto}
        onClose={() => setFechamentoAberto(false)}
      />

      <ChargeMessageModal
        open={modeloAberto}
        onClose={() => setModeloAberto(false)}
      />

      <ConfirmationModal
        title={excluindo ? `Excluir "${excluindo.description}"?` : ""}
        open={Boolean(excluindo)}
        onClose={() => setExcluindo(null)}
        onConfirm={() => excluir(excluindo)}
      >
        O lançamento some do caixa e do histórico. Se ele veio de uma O.S., a
        ordem de serviço continua como está.
      </ConfirmationModal>

      <MainHeader>
        <Title subtitle="Contas a receber e a pagar da sua loja. Não confundir com Financeiro, que é a assinatura do CRM.">
          Caixa
        </Title>
        <MainHeaderButtonsWrapper>
          {user.profile === "admin" && (
            <Button
              variant="outlined"
              color="primary"
              startIcon={<NotificationsActiveOutlinedIcon />}
              onClick={() => setModeloAberto(true)}
            >
              Modelo de cobrança
            </Button>
          )}
          <Button
            variant="outlined"
            color="primary"
            startIcon={<NotificationsActiveOutlinedIcon />}
            onClick={() => setCobrancaAvulsa(true)}
          >
            Cobrar
          </Button>
          <Button
            variant="outlined"
            color="primary"
            startIcon={<LockOutlinedIcon />}
            onClick={() => setFechamentoAberto(true)}
          >
            Fechar caixa
          </Button>
          <Button
            variant="contained"
            color="primary"
            onClick={() => {
              setEditando(null);
              setModalOpen(true);
            }}
          >
            Novo lançamento
          </Button>
        </MainHeaderButtonsWrapper>
      </MainHeader>

      <Paper className={classes.mainPaper} variant="outlined" ref={paperRef}>
        <div className={classes.filtros}>
          <TextField
            select
            size="small"
            variant="outlined"
            label="Tipo"
            value={type}
            onChange={(e) => setType(e.target.value)}
            style={{ minWidth: 130 }}
          >
            <MenuItem value="">Tudo</MenuItem>
            {ENTRY_TYPES.map((t) => (
              <MenuItem key={t.value} value={t.value}>
                {t.label}
              </MenuItem>
            ))}
          </TextField>

          <TextField
            select
            size="small"
            variant="outlined"
            label="Situação"
            value={situation}
            onChange={(e) => setSituation(e.target.value)}
            style={{ minWidth: 140 }}
          >
            {SITUATIONS.map((s) => (
              <MenuItem key={s.value} value={s.value}>
                {s.label}
              </MenuItem>
            ))}
          </TextField>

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
          <Typography className={classes.dica} style={{ marginLeft: 4 }}>
            O período corta pelo vencimento.
          </Typography>
        </div>

        {resumo && (
          <Grid container spacing={1} className={classes.resumo}>
            {cartao("A receber", resumo.aReceber, LARANJA, "ainda em aberto")}
            {cartao("Recebido", resumo.recebido, VERDE, "já entrou")}
            {cartao("A pagar", resumo.aPagar, LARANJA, "ainda em aberto")}
            {cartao(
              "Saldo realizado",
              resumo.saldoRealizado,
              resumo.saldoRealizado >= 0 ? VERDE : VERMELHO,
              // Previsto e realizado separados de propósito: misturar os dois
              // faz o lojista achar que tem dinheiro que ainda não recebeu.
              `previsto ${formatMoney(resumo.saldoPrevisto)}`
            )}
          </Grid>
        )}

        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Descrição</TableCell>
              <TableCell>Cliente</TableCell>
              <TableCell>Categoria</TableCell>
              <TableCell>Vencimento</TableCell>
              <TableCell>Situação</TableCell>
              <TableCell align="right">Valor</TableCell>
              <TableCell align="center">Ações</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {entries.map((entry) => {
              const sit = entrySituation(entry);
              const receita = entry.type === "receita";
              return (
                <TableRow key={entry.id}>
                  <TableCell>
                    {entry.description}
                    {entry.serviceOrder && (
                      <div className={classes.dica}>
                        O.S. nº {entry.serviceOrder.number}
                      </div>
                    )}
                  </TableCell>
                  <TableCell>
                    {entry.contact?.name || (
                      /* Travessão, não vazio: coluna em branco lê como dado
                         faltando por defeito, e aqui é escolha de quem lançou. */
                      <span className={classes.dica}>—</span>
                    )}
                    {entry.chargeCount > 0 && (
                      <div className={classes.dica}>
                        cobrado {entry.chargeCount}x
                        {entry.lastChargedAt &&
                          ` · ${formatDate(entry.lastChargedAt)}`}
                      </div>
                    )}
                  </TableCell>
                  <TableCell>{entry.category || "—"}</TableCell>
                  <TableCell>{formatDate(entry.dueDate)}</TableCell>
                  <TableCell>
                    {sit === "pago" && <Tag color={VERDE}>Pago</Tag>}
                    {sit === "vencido" && <Tag color={VERMELHO}>Vencido</Tag>}
                    {sit === "aberto" && <Tag color={LARANJA}>Em aberto</Tag>}
                  </TableCell>
                  <TableCell
                    align="right"
                    className={classes.valorLinha}
                    style={{ color: receita ? VERDE : VERMELHO }}
                  >
                    {receita ? "+" : "−"} {formatMoney(entry.amount)}
                  </TableCell>
                  <TableCell align="center">
                    <Tooltip
                      title={entry.paidAt ? "Desfazer baixa" : "Marcar como pago"}
                    >
                      <IconButton
                        size="small"
                        aria-label={
                          entry.paidAt
                            ? `Desfazer baixa de ${entry.description}`
                            : `Marcar ${entry.description} como pago`
                        }
                        onClick={() => baixar(entry)}
                      >
                        {entry.paidAt ? (
                          <UndoIcon fontSize="small" />
                        ) : (
                          <CheckCircleOutlineIcon fontSize="small" />
                        )}
                      </IconButton>
                    </Tooltip>
                    {/*
                      * Só conta a RECEBER em aberto. Cobrar o que já foi pago
                      * manda o cliente pagar duas vezes, e despesa é dívida da
                      * loja com o fornecedor — não há a quem cobrar por aqui.
                      */}
                    {receita && !entry.paidAt && (
                      <Tooltip
                        title={
                          entry.contactId
                            ? "Cobrar por WhatsApp ou SMS"
                            : "Vincule um cliente ao lançamento para poder cobrar"
                        }
                      >
                        {/* O span carrega o tooltip do botão desabilitado: o
                            MUI não dispara evento em elemento desabilitado, e
                            sem ele o motivo não apareceria justamente no caso
                            em que a pessoa precisa dele. */}
                        <span>
                          <IconButton
                            size="small"
                            disabled={!entry.contactId}
                            aria-label={`Cobrar ${entry.description}`}
                            onClick={() => setCobrando(entry)}
                          >
                            <NotificationsActiveOutlinedIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                    )}
                    <Tooltip title="Editar">
                      <IconButton
                        size="small"
                        aria-label={`Editar ${entry.description}`}
                        onClick={() => {
                          setEditando(entry);
                          setModalOpen(true);
                        }}
                      >
                        <EditIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    {user.profile === "admin" && (
                      <Tooltip title="Excluir">
                        <IconButton
                          size="small"
                          aria-label={`Excluir ${entry.description}`}
                          onClick={() => setExcluindo(entry)}
                        >
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}

            {loading && <TableRowSkeleton columns={7} />}

            {!loading && !entries.length && (
              <EmptyState
                colSpan={7}
                icon={<AttachMoneyOutlinedIcon />}
                title="Nenhum lançamento no período"
                description="Lance o que entra e o que sai para acompanhar o caixa. As O.S. concluídas viram conta a receber sozinhas."
              />
            )}
          </TableBody>
        </Table>
      </Paper>

      {/* Fora do Paper que rola, senão desceria com a tabela. */}
      {count > 0 && (
        <TablePagination
          component="div"
          count={count}
          page={pageNumber - 1}
          onChangePage={(e, novaPagina) => {
            setPageNumber(novaPagina + 1);
            if (paperRef.current) paperRef.current.scrollTop = 0;
          }}
          rowsPerPage={porPagina}
          rowsPerPageOptions={OPCOES_POR_PAGINA}
          onChangeRowsPerPage={(e) => setPorPagina(Number(e.target.value))}
          labelRowsPerPage="Lançamentos por página:"
          labelDisplayedRows={({ from, to, count: total }) =>
            `${from}–${to} de ${total.toLocaleString("pt-BR")}`
          }
          backIconButtonProps={{ "aria-label": "Página anterior" }}
          nextIconButtonProps={{ "aria-label": "Próxima página" }}
        />
      )}
    </MainContainer>
  );
};

export default Finance;
