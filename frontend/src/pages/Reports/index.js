import React, { useCallback, useEffect, useRef, useState } from "react";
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
import TextField from "@material-ui/core/TextField";
import MenuItem from "@material-ui/core/MenuItem";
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
import Satisfaction from "./Satisfaction";
import {
  answerChannel,
  statusLabel,
  statusColor,
  formatDuration,
  formatDateTime,
} from "../../helpers/reports";
import { rotuloDaPlataforma } from "../../helpers/origemDoLead";
import {
  corDoResultado,
  rotuloDoResultado,
} from "../../helpers/resultadoDoMotivo";

const COLUMNS = 14;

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
  campaigns: [],
  pages: [],
  outcome: "",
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
    // A tabela tem 14 colunas e passava da borda direita da página (Fábio,
    // 09/10/2026). Quem rola na horizontal é SÓ a tabela, dentro do Paper; o
    // rodapé de páginas fica parado, fora da área rolável.
    overflow: "hidden",
  },
  tabelaRolavel: {
    overflowX: "auto",
    ...theme.scrollbarStyles,
    "& table": { minWidth: 1280 },
    "& th": { whiteSpace: "nowrap" },
  },
  /*
   * O rodapé fica FORA da tabela e dentro do Paper. Dentro, ele seria mais
   * uma linha e rolaria junto com as 100 de cima — e trocar de página
   * exigiria rolar até o fim de novo.
   */
  rodapeDePaginas: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: theme.spacing(1),
    padding: theme.spacing(1, 1.5),
    borderTop: `1px solid ${theme.palette.borda}`,
  },
  controlesDePagina: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
  },
  seletorDeTamanho: {
    minWidth: 140,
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
  /** Linhas por página. 30 é o padrão histórico do servidor. */
  const [pageSize, setPageSize] = useState(30);
  // Clicar em "Aplicar filtros" sem mexer em nada tem que recarregar mesmo
  // assim — é como o usuário atualiza os números do dia.
  const [refreshKey, setRefreshKey] = useState(0);

  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(null);
  const [charts, setCharts] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  /** O total do período, para o rodapé saber quantas páginas existem. */
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);

  /*
   * Só a resposta do ÚLTIMO pedido vale. O agregado é lento (segundos nas
   * empresas grandes): trocando o filtro no meio, a resposta velha chegava
   * depois e pintava os números do filtro anterior sob os filtros novos.
   */
  const pedidoAtual = useRef(0);

  const fetchReport = useCallback(async () => {
    const meuPedido = ++pedidoAtual.current;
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
          // O id da opção É o nome da campanha — ver Filters.js.
          campaigns: applied.campaigns.map((c) => c.id),
          pages: (applied.pages || []).map((p) => p.id),
          outcome: applied.outcome || undefined,
          answeredVia: applied.answeredVia || undefined,
          scheduled: applied.scheduled || undefined,
          supportWait: applied.supportWait || undefined,
          pageNumber,
          pageSize,
        },
      });

      if (meuPedido !== pedidoAtual.current) return;

      /*
       * A lista é SUBSTITUÍDA, não acumulada.
       *
       * Acumular era da rolagem infinita; mantido, a página 2 apareceria
       * embaixo da 1 e o rodapé contaria 60 linhas como "31–60".
       */
      setRows(data.tickets);

      /*
       * O resumo e os gráficos só vêm na PRIMEIRA página — eles descrevem o
       * período, não a página, e recalculá-los custava 2,4 s por clique na
       * IBTECH. A partir da segunda o servidor manda nulo, e a tela preserva
       * o que já tem: apagá-los faria o topo da página piscar em branco a
       * cada troca de página.
       */
      if (data.summary) setSummary(data.summary);
      if (data.charts) setCharts(data.charts);

      setHasMore(data.hasMore);
      setTotal(data.count ?? 0);
      // O servidor devolve o tamanho que VALEU: pedindo 999999 e recebendo
      // 100, o seletor não pode continuar dizendo 999999.
      if (data.pageSize) setPageSize(data.pageSize);
    } catch (err) {
      if (meuPedido === pedidoAtual.current) toastError(err);
    } finally {
      if (meuPedido === pedidoAtual.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applied, pageNumber, pageSize, refreshKey]);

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

  /*
   * O atalho da tabela "Fechamento por campanha": clicar num número de lá
   * aplica o filtro daquela campanha (e, no "Fecharam", o resultado ganho), e
   * a lista embaixo passa a ser exatamente os leads que o número contava.
   * Sem isto a tabela diz "12 fecharam" e não há como ver QUAIS.
   *
   * Aplica em cima dos filtros já valendo — quem está olhando agosto quer os
   * leads de agosto daquela campanha —, mas troca o resultado, porque um
   * "só perda" herdado zeraria a lista dos que fecharam sem nada explicar.
   */
  const handleFiltrarCampanha = (campanha, outcome = "") => {
    const proximo = {
      ...applied,
      campaigns: [
        {
          id: campanha.title,
          name: campanha.title,
          platform: campanha.platform,
          leads: campanha.leads,
        },
      ],
      outcome,
    };
    setDraft(proximo);
    setPageNumber(1);
    setApplied(proximo);
    setRefreshKey((prev) => prev + 1);
    // Quem clicou está na tabela de campanhas, no meio da página; a lista
    // filtrada fica embaixo. Sem rolar, o clique parece não ter feito nada.
    if (tabelaRef.current) {
      tabelaRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  // O mesmo atalho, pela tabela "Leads por página do site".
  const handleFiltrarPagina = (pagina, outcome = "") => {
    const proximo = {
      ...applied,
      pages: [{ id: pagina.page, name: pagina.page, leads: pagina.leads }],
      outcome,
    };
    setDraft(proximo);
    setPageNumber(1);
    setApplied(proximo);
    setRefreshKey((prev) => prev + 1);
    if (tabelaRef.current) {
      tabelaRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleClear = () => {
    const cleared = defaultFilters();
    setDraft(cleared);
    setPageNumber(1);
    setApplied(cleared);
    setRefreshKey((prev) => prev + 1);
  };

  /*
   * Trocar de página ROLA DE VOLTA para o topo da tabela.
   *
   * Sem isso, quem clicou em "próxima" no rodapé continuaria no rodapé,
   * olhando as últimas linhas da página nova — e concluiria que o clique não
   * fez nada. Quem rola é a página inteira aqui, não a tabela.
   */
  const areaDeRolagem = useRef(null);
  const tabelaRef = useRef(null);

  const irParaPagina = (pagina) => {
    setPageNumber(pagina);
    if (areaDeRolagem.current) {
      areaDeRolagem.current.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  /*
   * As contas do rodapé, derivadas: guardá-las em estado abriria a chance de
   * ficarem defasadas do que está na tela, que é o defeito clássico de um
   * rodapé de paginação.
   *
   * `rows.length` e não `pageSize` no fim: a última página quase nunca está
   * cheia, e "1.921–1.950 de 1.940" é o tipo de número que faz o usuário
   * desconfiar do relatório inteiro.
   */
  const totalDePaginas = Math.max(1, Math.ceil(total / pageSize));
  const inicioDaPagina = total === 0 ? 0 : pageSize * (pageNumber - 1) + 1;
  const fimDaPagina = pageSize * (pageNumber - 1) + rows.length;

  const isFiltered =
    applied.tags.length > 0 ||
    applied.queues.length > 0 ||
    applied.users.length > 0 ||
    applied.whatsapps.length > 0 ||
    applied.closeReasons.length > 0 ||
    applied.platforms.length > 0 ||
    applied.campaigns.length > 0 ||
    (applied.pages || []).length > 0 ||
    !!applied.outcome ||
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

      <div className={classes.scrollArea} ref={areaDeRolagem}>
        <Filters values={draft} onChange={setDraft} />

        <Summary summary={summary} />

        <Charts
          charts={charts}
          summary={summary}
          onFiltrarCampanha={handleFiltrarCampanha}
          onFiltrarPagina={handleFiltrarPagina}
        />

        <Satisfaction dateFrom={applied.dateFrom} dateTo={applied.dateTo} />

        <Paper className={classes.mainPaper} variant="outlined" ref={tabelaRef}>
        <div className={classes.tabelaRolavel}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Contato</TableCell>
              <TableCell>Origem</TableCell>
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
                {/* De onde o lead veio — plataforma e campanha, pelas MESMAS
                    expressões da tabela "Fechamento por campanha" e do
                    filtro. Travessão = sem origem conhecida (chegou digitando
                    o número), que não é "outra origem". */}
                <TableCell className={classes.contactCell}>
                  {row.origin ? (
                    <>
                      <div>{rotuloDaPlataforma(row.origin.platform)}</div>
                      {row.origin.campaign &&
                        row.origin.campaign !== row.origin.platform && (
                          <div
                            className={classes.contactNumber}
                            title={row.origin.campaign}
                            style={{
                              maxWidth: 220,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {row.origin.campaign}
                          </div>
                        )}
                    </>
                  ) : (
                    <span className={classes.muted}>—</span>
                  )}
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
                  {/* O que foi agendado: produto, marca e modelo do card. */}
                  {row.scheduled && row.equipment && (
                    <span
                      className={classes.muted}
                      style={{ display: "block", fontSize: "0.75rem", marginTop: 2 }}
                    >
                      {[row.equipment.product, row.equipment.brand, row.equipment.model]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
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
                      <div>
                        {row.closeReason}
                        {/* O desfecho do motivo, pela MESMA régua do cartão
                            "Fecharam, vindos de campanha". É o que deixa
                            conferir, linha a linha, quem fechou de verdade. */}
                        {row.outcome && (
                          <Tag
                            color={corDoResultado(row.outcome, false)}
                            style={{ marginLeft: 6 }}
                            title="Como este motivo conta na taxa de fechamento (Configurações › Motivos)"
                          >
                            {rotuloDoResultado(row.outcome)}
                          </Tag>
                        )}
                      </div>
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
        </div>

        {/*
          O rodapé de páginas.

          Ele fica FORA do <Table> e dentro do Paper: dentro da tabela ele
          seria mais uma linha e rolaria junto com as 100 de cima.

          Aparece mesmo enquanto carrega — some só quando não há nada. Um
          rodapé que pisca a cada clique faz o botão fugir do dedo.
        */}
        {total > 0 && (
          <div className={classes.rodapeDePaginas}>
            <Typography variant="body2" className={classes.muted}>
              {`${inicioDaPagina}–${fimDaPagina} de ${total.toLocaleString("pt-BR")} atendimentos`}
            </Typography>

            <div className={classes.controlesDePagina}>
              <TextField
                select
                size="small"
                variant="outlined"
                value={pageSize}
                onChange={(e) => {
                  // Mudar o tamanho volta para a primeira página: a linha 47
                  // de 30 em 30 não é a mesma de 100 em 100, e ficar na
                  // página 2 mostraria um trecho que ninguém pediu.
                  setPageSize(Number(e.target.value));
                  irParaPagina(1);
                }}
                disabled={loading}
                className={classes.seletorDeTamanho}
              >
                {[30, 50, 100].map((n) => (
                  <MenuItem key={n} value={n}>
                    {n} por página
                  </MenuItem>
                ))}
              </TextField>

              <Button
                size="small"
                disabled={pageNumber <= 1 || loading}
                onClick={() => irParaPagina(pageNumber - 1)}
              >
                Anterior
              </Button>

              <Typography variant="body2" className={classes.muted}>
                {`Página ${pageNumber} de ${totalDePaginas}`}
              </Typography>

              <Button
                size="small"
                disabled={!hasMore || loading}
                onClick={() => irParaPagina(pageNumber + 1)}
              >
                Próxima
              </Button>
            </div>
          </div>
        )}
        </Paper>
      </div>
    </MainContainer>
  );
};

export default Reports;
