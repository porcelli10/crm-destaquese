import React, { useCallback, useEffect, useState } from "react";
import { toast } from "react-toastify";
import moment from "moment";

import Paper from "@material-ui/core/Paper";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import Button from "@material-ui/core/Button";
import Typography from "@material-ui/core/Typography";
import { makeStyles } from "@material-ui/core/styles";

import AssessmentOutlinedIcon from "@material-ui/icons/AssessmentOutlined";
import BackspaceOutlinedIcon from "@material-ui/icons/BackspaceOutlined";

import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import Title from "../../components/Title";
import EmptyState from "../../components/EmptyState";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import ButtonWithSpinner from "../../components/ButtonWithSpinner";
import Tag from "../../components/Tag";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import Filters from "./Filters";
import Summary from "./Summary";
import Charts from "./Charts";
import {
  answerChannel,
  statusLabel,
  statusColor,
  formatDuration,
  formatDateTime,
} from "../../helpers/reports";

const COLUMNS = 13;

const defaultFilters = () => ({
  // Mês corrente: é o recorte que o gestor pede primeiro, e evita abrir a tela
  // varrendo a base inteira.
  dateFrom: moment().startOf("month").format("YYYY-MM-DD"),
  dateTo: moment().format("YYYY-MM-DD"),
  status: "",
  tagMode: "any",
  tags: [],
  queues: [],
  users: [],
  whatsapps: [],
  closeReasons: [],
  platforms: [],
  answeredVia: "",
  scheduled: "",
  supportWait: "",
});

const useStyles = makeStyles((theme) => ({
  // Diferente das outras telas de listagem, aqui quem rola é a página inteira,
  // não só a tabela: com filtros, resumo e três gráficos acima dela, uma
  // tabela de altura fixa sobraria uns poucos pixels. O `MainContainer` é
  // compartilhado por 24 telas e não foi tocado.
  scrollArea: {
    flex: 1,
    overflowY: "auto",
    paddingRight: theme.spacing(0.5),
    ...theme.scrollbarStyles,
  },
  mainPaper: {
    padding: theme.spacing(1),
  },
  contactCell: {
    lineHeight: 1.3,
  },
  contactNumber: {
    fontSize: "0.75rem",
    color: theme.palette.type === "light" ? "#6B6B6B" : theme.palette.tintaSuave,
  },
  tagList: {
    display: "flex",
    flexWrap: "wrap",
    gap: 4,
  },
  statusDot: {
    display: "inline-block",
    width: 8,
    height: 8,
    borderRadius: "50%",
    marginRight: 6,
    verticalAlign: "middle",
  },
  muted: {
    color: theme.palette.type === "light" ? "#8A8A8A" : theme.palette.tintaFraca,
  },
}));

const Reports = () => {
  const classes = useStyles();

  const [draft, setDraft] = useState(defaultFilters);
  const [applied, setApplied] = useState(defaultFilters);
  const [pageNumber, setPageNumber] = useState(1);
  // Clicar em "Aplicar filtros" sem mexer em nada tem que recarregar mesmo
  // assim — é como o usuário atualiza os números do dia.
  const [refreshKey, setRefreshKey] = useState(0);

  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(null);
  const [charts, setCharts] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get("/reports/tickets", {
        params: {
          dateFrom: applied.dateFrom || undefined,
          dateTo: applied.dateTo || undefined,
          status: applied.status || undefined,
          tagMode: applied.tagMode,
          tagIds: applied.tags.map((tag) => tag.id),
          queueIds: applied.queues.map((queue) => queue.id),
          userIds: applied.users.map((user) => user.id),
          whatsappIds: applied.whatsapps.map((whatsApp) => whatsApp.id),
          closeReasonIds: applied.closeReasons.map((reason) => reason.id),
          platforms: applied.platforms.map((p) => p.id),
          answeredVia: applied.answeredVia || undefined,
          scheduled: applied.scheduled || undefined,
          supportWait: applied.supportWait || undefined,
          pageNumber,
        },
      });

      // Página 1 troca a lista; as seguintes empilham (rolagem infinita).
      setRows((prev) =>
        pageNumber === 1 ? data.tickets : [...prev, ...data.tickets]
      );
      setSummary(data.summary);
      setCharts(data.charts);
      setHasMore(data.hasMore);
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied, pageNumber, refreshKey]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const handleApply = () => {
    if (
      draft.dateFrom &&
      draft.dateTo &&
      moment(draft.dateFrom).isAfter(moment(draft.dateTo))
    ) {
      toast.error("A data inicial não pode ser depois da data final.");
      return;
    }

    setPageNumber(1);
    setApplied(draft);
    setRefreshKey((prev) => prev + 1);
  };

  const handleClear = () => {
    const cleared = defaultFilters();
    setDraft(cleared);
    setPageNumber(1);
    setApplied(cleared);
    setRefreshKey((prev) => prev + 1);
  };

  const handleScroll = (e) => {
    if (!hasMore || loading) return;
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    if (scrollHeight - (scrollTop + 100) < clientHeight) {
      setPageNumber((prev) => prev + 1);
    }
  };

  const isFiltered =
    applied.tags.length > 0 ||
    applied.queues.length > 0 ||
    applied.users.length > 0 ||
    applied.whatsapps.length > 0 ||
    applied.closeReasons.length > 0 ||
    !!applied.answeredVia ||
    !!applied.scheduled ||
    !!applied.supportWait ||
    !!applied.status;

  return (
    <MainContainer>
      <MainHeader>
        <Title subtitle="Atendimentos por período, etiqueta, fila, atendente e canal.">
          Relatórios
        </Title>
        <MainHeaderButtonsWrapper>
          <Button
            variant="outlined"
            color="primary"
            startIcon={<BackspaceOutlinedIcon />}
            onClick={handleClear}
          >
            Limpar
          </Button>
          <ButtonWithSpinner
            loading={loading}
            variant="contained"
            color="primary"
            onClick={handleApply}
          >
            Aplicar filtros
          </ButtonWithSpinner>
        </MainHeaderButtonsWrapper>
      </MainHeader>

      <div className={classes.scrollArea} onScroll={handleScroll}>
        <Filters values={draft} onChange={setDraft} />

        <Summary summary={summary} />

        <Charts charts={charts} summary={summary} />

        <Paper className={classes.mainPaper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Contato</TableCell>
              <TableCell>Conexão</TableCell>
              <TableCell>Fila</TableCell>
              <TableCell>Atendido por</TableCell>
              <TableCell>Respondido por</TableCell>
              <TableCell align="center">Agendou</TableCell>
              <TableCell align="center">Espera no Suporte</TableCell>
              <TableCell>Etiquetas</TableCell>
              <TableCell>Situação</TableCell>
              <TableCell>Motivo</TableCell>
              <TableCell align="center">Aberto em</TableCell>
              <TableCell align="center">1ª resposta</TableCell>
              <TableCell align="center">Última msg.</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id} hover>
                <TableCell className={classes.contactCell}>
                  <div>{row.contactName || "—"}</div>
                  <div className={classes.contactNumber}>
                    {row.contactNumber}
                  </div>
                </TableCell>
                <TableCell>{row.whatsappName || "—"}</TableCell>
                <TableCell>
                  {row.queueName ? (
                    <Tag color={row.queueColor || "#BFBFBF"}>
                      {row.queueName}
                    </Tag>
                  ) : (
                    <span className={classes.muted}>Sem fila</span>
                  )}
                </TableCell>
                {/* Sem atendente = a IA cuidou sozinha. O banco não registra
                    "quem respondeu", então o critério é este — o mesmo do
                    gráfico e dos cartões, para os três não se contradizerem. */}
                <TableCell>
                  {row.userName || (
                    <Tag color="#BFBFBF" title="Nenhum atendente assumiu — respondido pelo agente de IA">
                      IA
                    </Tag>
                  )}
                </TableCell>
                {/* Onde a resposta foi digitada — celular ou painel. É a
                    fotografia do atendimento inteiro: quem respondeu pelos
                    dois lados aparece como "Celular e CRM", nunca como um só.
                    A classificação vem do servidor, pela mesma expressão que
                    alimenta os cartões, para linha e cartão não se
                    contradizerem. */}
                <TableCell>
                  <Tag
                    color={answerChannel(row.answeredVia).color}
                    title={answerChannel(row.answeredVia).description}
                  >
                    {answerChannel(row.answeredVia).label}
                  </Tag>
                </TableCell>
                {/* Virou agendamento. Vem marcado do servidor, pela MESMA
                    expressão que conta o cartão do resumo — a linha dizer
                    "não" com o cartão contando "sim" seria a contradição mais
                    cara desta tela. */}
                <TableCell align="center">
                  {row.scheduled ? (
                    <Tag color="#2E7D32" title="Virou agendamento">
                      Agendou
                    </Tag>
                  ) : (
                    <span className={classes.muted}>—</span>
                  )}
                </TableCell>
                {/* Quanto tempo o lead ficou (ou está) na coluna Suporte sem
                    resposta de gente. Vermelho = ainda esperando. Traço = o
                    card nunca passou pela coluna, que NÃO é o mesmo que zero
                    de espera. */}
                <TableCell align="center">
                  {row.supportWait === null || row.supportWait === undefined ? (
                    <span className={classes.muted}>—</span>
                  ) : (
                    <span
                      style={row.supportWaiting ? { color: "#C62828", fontWeight: 600 } : undefined}
                      title={
                        row.supportWaiting
                          ? "Ainda sem resposta de atendente"
                          : "Tempo até a primeira resposta de um atendente"
                      }
                    >
                      {formatDuration(row.supportWait)}
                    </span>
                  )}
                </TableCell>
                <TableCell>
                  {row.tags.length ? (
                    <div className={classes.tagList}>
                      {row.tags.map((tag) => (
                        <Tag key={tag.id} color={tag.color}>
                          {tag.name}
                        </Tag>
                      ))}
                    </div>
                  ) : (
                    <span className={classes.muted}>—</span>
                  )}
                </TableCell>
                <TableCell>
                  <span
                    className={classes.statusDot}
                    style={{ backgroundColor: statusColor(row.status) }}
                  />
                  {statusLabel(row.status)}
                </TableCell>
                {/* O motivo vem da FOTOGRAFIA guardada no atendimento, não de
                    um join: renomear o motivo depois não reescreve o que já foi
                    fechado. A observação é do atendente e não entra em conta
                    nenhuma — por isso aparece como texto secundário, não como
                    coluna própria. */}
                <TableCell className={classes.contactCell}>
                  {row.closeReason ? (
                    <>
                      <div>{row.closeReason}</div>
                      {row.closeNote && (
                        <div
                          className={classes.contactNumber}
                          title={row.closeNote}
                        >
                          {row.closeNote}
                        </div>
                      )}
                    </>
                  ) : (
                    <span className={classes.muted}>—</span>
                  )}
                </TableCell>
                <TableCell align="center">
                  {formatDateTime(row.createdAt)}
                </TableCell>
                <TableCell align="center">
                  {formatDuration(row.firstResponse)}
                </TableCell>
                <TableCell align="center">
                  {formatDateTime(row.lastMessageAt)}
                </TableCell>
              </TableRow>
            ))}

            {loading && <TableRowSkeleton columns={COLUMNS} />}

            {!loading && rows.length === 0 && (
              <EmptyState
                colSpan={COLUMNS}
                icon={<AssessmentOutlinedIcon />}
                title={
                  isFiltered
                    ? "Nenhum atendimento com esses filtros"
                    : "Nenhum atendimento no período"
                }
                description={
                  isFiltered
                    ? "Tire uma etiqueta ou amplie o período para ver mais resultados."
                    : "Escolha outro intervalo de datas para ver o histórico de atendimentos."
                }
              />
            )}
          </TableBody>
        </Table>

        {!loading && rows.length > 0 && (
          <Typography
            variant="body2"
            align="center"
            className={classes.muted}
            style={{ padding: 12, fontSize: "0.75rem" }}
          >
            {hasMore
              ? `Mostrando ${rows.length} de ${summary?.total ?? 0} atendimentos — role para carregar mais.`
              : `${rows.length} de ${summary?.total ?? 0} atendimentos.`}
          </Typography>
        )}
        </Paper>
      </div>
    </MainContainer>
  );
};

export default Reports;
