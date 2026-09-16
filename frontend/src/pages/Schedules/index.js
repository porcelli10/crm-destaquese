import React, {
  useState,
  useEffect,
  useReducer,
  useCallback,
  useContext,
  useRef,
} from "react";
import { toast } from "react-toastify";
import { useHistory } from "react-router-dom";
import { makeStyles, useTheme } from "@material-ui/core/styles";
import useMediaQuery from "@material-ui/core/useMediaQuery";
import Paper from "@material-ui/core/Paper";
import Button from "@material-ui/core/Button";
import TextField from "@material-ui/core/TextField";
import InputAdornment from "@material-ui/core/InputAdornment";
import MainContainer from "../../components/MainContainer";
import MainHeader from "../../components/MainHeader";
import Title from "../../components/Title";
import api from "../../services/api";
import { i18n } from "../../translate/i18n";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import ScheduleModal from "../../components/ScheduleModal";
import ConfirmationModal from "../../components/ConfirmationModal";
import GoogleCalendarConnect from "../../components/GoogleCalendarConnect";
import GoogleEventModal, {
  fimRealDeDiaInteiro,
} from "../../components/GoogleEventModal";
import AppointmentModal from "../../components/AppointmentModal";
import EventAvailableOutlinedIcon from "@material-ui/icons/EventAvailableOutlined";
import toastError from "../../errors/toastError";
import moment from "moment";
import { SocketContext } from "../../context/Socket/SocketContext";
import { AuthContext } from "../../context/Auth/AuthContext";
import usePlans from "../../hooks/usePlans";
import { Calendar, momentLocalizer } from "react-big-calendar";
import "moment/locale/pt-br";
import "react-big-calendar/lib/css/react-big-calendar.css";
import SearchIcon from "@material-ui/icons/Search";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import EditIcon from "@material-ui/icons/Edit";

import "./Schedules.css"; // Importe o arquivo CSS
import { createMomentLocalizer } from "../../translate/calendar-locale";

// Defina a função getUrlParam antes de usá-la
function getUrlParam(paramName) {
  const searchParams = new URLSearchParams(window.location.search);
  return searchParams.get(paramName);
}

/*
 * O react-big-calendar avisa a faixa visível de DUAS formas: no mês e na agenda
 * manda `{ start, end }`; na semana e no dia manda um ARRAY de dias. Tratar só o
 * objeto faria a busca da agenda do Google parar de acontecer justamente nas
 * visões de semana e dia.
 */
const normalizarIntervalo = (range) => {
  if (Array.isArray(range)) {
    if (!range.length) return null;
    return {
      start: moment(range[0]).startOf("day").toISOString(),
      end: moment(range[range.length - 1]).endOf("day").toISOString(),
    };
  }
  if (range?.start && range?.end) {
    return {
      start: moment(range.start).startOf("day").toISOString(),
      end: moment(range.end).endOf("day").toISOString(),
    };
  }
  return null;
};

// A tela abre no mês, e o calendário só avisa a faixa quando o usuário NAVEGA —
// na primeira renderização não chama nada. Sem este intervalo inicial, a agenda
// só apareceria depois de trocar de mês e voltar.
const intervaloInicial = () => ({
  start: moment().startOf("month").startOf("week").toISOString(),
  end: moment().endOf("month").endOf("week").toISOString(),
});

/*
 * O chip do mês é uma faixa de ~18px, e é ELE a unidade de leitura desta tela:
 * com dezenas de compromissos no período, cada pixel de altura decide quantos
 * cabem antes do "+N mais". Daí 12px em vez de 14, uma linha só e reticências.
 */
const eventTitleStyle = {
  fontSize: 12,
  lineHeight: 1.35,
  overflow: "hidden",
  whiteSpace: "nowrap",
  textOverflow: "ellipsis",
  minWidth: 0,
  flex: 1,
};

/*
 * A HORA vai na frente do nome no mês. Num dia com cinco compromissos o nome
 * sozinho não diz qual é qual — e a visão de mês, que é justamente onde eles se
 * acumulam, não mostra horário nenhum por conta própria.
 */
const horaDoEvento = (quando) => moment(quando).format("HH:mm");

/*
 * Na AGENDA a hora já tem coluna própria e o "chip" vira a LINHA inteira:
 * repetir o horário e desenhar ali dentro os ícones de editar/excluir era o que
 * transformava a lista numa parede. Aqui sai só o texto — quem quer editar
 * clica na linha, que é o alvo grande.
 */
const EventoNaAgenda = ({ event }) => (
  <span className="agenda-event-title">{event.titleText}</span>
);

const componentesDoCalendario = { agenda: { event: EventoNaAgenda } };

var defaultMessages = {
  date: i18n.t("schedules.messages.date"),
  time: i18n.t("schedules.messages.time"),
  event: i18n.t("schedules.messages.event"),
  allDay: i18n.t("schedules.messages.allDay"),
  week: i18n.t("schedules.messages.week"),
  work_week: i18n.t("schedules.messages.work_week"),
  day: i18n.t("schedules.messages.day"),
  month: i18n.t("schedules.messages.month"),
  previous: i18n.t("schedules.messages.previous"),
  next: i18n.t("schedules.messages.next"),
  yesterday: i18n.t("schedules.messages.yesterday"),
  tomorrow: i18n.t("schedules.messages.tomorrow"),
  today: i18n.t("schedules.messages.today"),
  agenda: i18n.t("schedules.messages.agenda"),
  noEventsInRange: i18n.t("schedules.messages.noEventsInRange"),
  showMore: function showMore(total) {
    return "+" + total + " " + i18n.t("schedules.messages.showMore");
  }
};

const reducer = (state, action) => {
  if (action.type === "LOAD_SCHEDULES") {
    return [...state, ...action.payload];
  }

  if (action.type === "UPDATE_SCHEDULES") {
    const schedule = action.payload;
    const scheduleIndex = state.findIndex((s) => s.id === schedule.id);

    if (scheduleIndex !== -1) {
      state[scheduleIndex] = schedule;
      return [...state];
    } else {
      return [schedule, ...state];
    }
  }

  if (action.type === "DELETE_SCHEDULE") {
    const scheduleId = action.payload;
    return state.filter((s) => s.id !== scheduleId);
  }

  if (action.type === "RESET") {
    return [];
  }

  return state;
};

const useStyles = makeStyles((theme) => ({
  mainPaper: {
    flex: 1,
    padding: theme.spacing(1),
    // O calendário PREENCHE o papel (ver `calendario` abaixo), então quem rola
    // é ele. O papel só rola no celular, onde a altura mínima do calendário é
    // maior do que o espaço disponível.
    display: "flex",
    flexDirection: "column",
    overflowY: "auto",
    ...theme.scrollbarStyles,

    /*
     * O CSS do react-big-calendar é claro e fixo: fio `#DDD`, dia fora do mês
     * `#e6e6e6`, hoje `#eaf6ff`. No modo escuro isso virava uma grade de linhas
     * brancas com blocos claros no meio de um painel escuro. A biblioteca não
     * tem tema — a saída é redesenhar as poucas classes que pintam.
     */
    "& .rbc-month-view, & .rbc-time-view, & .rbc-agenda-view table.rbc-agenda-table": {
      border: `1px solid ${theme.palette.borda}`,
      borderRadius: 10,
    },
    "& .rbc-header, & .rbc-day-bg + .rbc-day-bg, & .rbc-month-row + .rbc-month-row, & .rbc-time-content, & .rbc-time-header-content, & .rbc-timeslot-group":
      {
        borderColor: theme.palette.borda,
      },
    "& .rbc-header": {
      padding: "8px 4px",
      fontWeight: 600,
      color: theme.palette.tintaSuave,
      borderBottomColor: theme.palette.borda,
      // No celular o nome do dia por extenso ("segunda-feira") não cabe em 1/7
      // da largura: ele quebra em três linhas e come a altura das células.
      [theme.breakpoints.down("xs")]: {
        padding: "6px 2px",
        fontSize: 11,
      },
    },
    "& .rbc-off-range-bg": {
      backgroundColor: theme.palette.type === "light"
        ? "#F1EEE8"
        : "rgba(255,255,255,0.03)",
    },
    "& .rbc-off-range .rbc-button-link": {
      color: theme.palette.tintaFraca,
    },
    "& .rbc-today": {
      backgroundColor: theme.palette.marcaSuave,
    },
    "& .rbc-date-cell": {
      padding: "4px 6px",
      color: theme.palette.text.primary,
      fontSize: 12,
    },

    /*
     * A densidade do mês. O padrão da biblioteca gasta 2px de padding no chip e
     * 1px em cada segmento; em uma célula de ~90px isso é a diferença entre
     * caber três compromissos e caber cinco antes do "+N mais".
     */
    "& .rbc-event": {
      padding: "1px 6px",
      borderRadius: 6,
      fontSize: 12,
      minHeight: 18,
    },
    /*
     * No MÊS a altura do chip é CRAVADA, e o motivo é a medição da biblioteca:
     * ela decide quantos chips cabem medindo um chip fantasma (`&nbsp;` com
     * `line-height: normal`), enquanto o chip real tem título com
     * `line-height: 1.35` e ícones dentro — uns pixels a mais por linha, que
     * em quatro linhas viram o "+N mais" empurrado para fora da célula. Com a
     * altura fixa, fantasma e real medem o mesmo por construção.
     *
     * Só no mês: na semana e no dia a altura do chip é a duração do evento.
     */
    "& .rbc-month-view .rbc-event": {
      height: 20,
      minHeight: 20,
      padding: "0 6px",
      boxSizing: "border-box",
      display: "flex",
      alignItems: "center",
    },
    "& .rbc-month-view .rbc-event-content": {
      lineHeight: "18px",
      width: "100%",
    },
    "& .rbc-row-segment": {
      padding: "0 2px 1px 2px",
    },

    "& .rbc-toolbar": {
      gap: theme.spacing(1),
      marginBottom: theme.spacing(1.5),
      // Empilhado, a barra ocupa três linhas e os botões viram alvos de dedo.
      // Lado a lado em 360px, "Anterior/Hoje/Próximo" e as quatro visões saem
      // da tela.
      [theme.breakpoints.down("xs")]: {
        flexDirection: "column",
        alignItems: "stretch",
      },
    },
    "& .rbc-toolbar .rbc-toolbar-label": {
      fontWeight: 600,
      textTransform: "capitalize",
      color: theme.palette.tinta,
    },
    "& .rbc-btn-group": {
      [theme.breakpoints.down("xs")]: {
        display: "flex",
        "& > button": { flex: 1 },
      },
    },
    "& .rbc-toolbar button": {
      color: theme.palette.text.primary,
      borderColor: theme.palette.borda,
      borderRadius: 8,
    },
    "& .rbc-toolbar button:hover, & .rbc-toolbar button:focus": {
      backgroundColor: theme.palette.marcaSuave,
      borderColor: theme.palette.borda,
    },
    "& .rbc-toolbar button.rbc-active": {
      backgroundColor: theme.palette.marcaSuaveForte,
      borderColor: theme.palette.primary.main,
      color: theme.palette.primary.main,
      boxShadow: "none",
    },
    "& .rbc-show-more": {
      backgroundColor: "transparent",
      color: theme.palette.primary.main,
      fontSize: 11,
      // A mesma altura de um chip: ele ocupa a última vaga que a medição
      // reservou, e mais alto que ela voltaria a sobrar para fora da célula.
      lineHeight: "18px",
      height: 20,
      padding: "0 6px",
    },

    /*
     * O balão do "+N mais" (`popup`). Sem tema ele nasce branco com sombra
     * preta — ilegível no modo escuro, que é justamente onde ele mais aparece
     * (o dia cheio). O teto de altura existe porque um dia com 20 compromissos
     * produziria um balão maior que a tela, sem rolagem própria.
     */
    "& .rbc-overlay": {
      backgroundColor: theme.palette.superficie,
      border: `1px solid ${theme.palette.borda}`,
      borderRadius: 10,
      boxShadow: theme.shadows[6],
      padding: 8,
      maxHeight: 320,
      maxWidth: 320,
      overflowY: "auto",
      ...theme.scrollbarStyles,
    },
    "& .rbc-overlay-header": {
      margin: "-8px -8px 6px -8px",
      padding: "6px 10px",
      borderBottomColor: theme.palette.borda,
      color: theme.palette.tintaSuave,
      fontWeight: 600,
      textTransform: "capitalize",
    },

    /*
     * A visão AGENDA é a que salva o mês lotado — e era a pior de ler. O
     * `eventPropGetter` do react-big-calendar aplica cor e fundo no `<tr>`
     * INTEIRO (não num chip), então uma lista de disparos virava uma parede
     * roxa com texto branco. Aqui o fundo é neutralizado e a origem vira um fio
     * de 3px na lateral — mesma informação, sem o bloco de cor.
     */
    "& .rbc-agenda-view": {
      ...theme.scrollbarStyles,
    },
    "& .rbc-agenda-view table.rbc-agenda-table thead > tr > th": {
      borderBottomColor: theme.palette.borda,
      color: theme.palette.tintaSuave,
      fontWeight: 600,
    },
    "& .rbc-agenda-view table.rbc-agenda-table tbody > tr > td": {
      borderTopColor: theme.palette.borda,
      color: theme.palette.text.primary,
      padding: "8px 10px",
      verticalAlign: "middle",
    },
    "& .rbc-agenda-view table.rbc-agenda-table tbody > tr.evento-crm, & .rbc-agenda-view table.rbc-agenda-table tbody > tr.evento-google":
      {
        background: "transparent !important",
        color: `${theme.palette.text.primary} !important`,
      },
    "& .rbc-agenda-view tbody > tr.evento-crm .rbc-agenda-event-cell": {
      borderLeft: `3px solid ${theme.palette.primary.main}`,
    },
    "& .rbc-agenda-view tbody > tr.evento-google .rbc-agenda-event-cell": {
      borderLeft: `3px solid ${theme.palette.tintaSuave}`,
    },
    "& .rbc-agenda-view tbody > tr:hover > td": {
      backgroundColor: theme.palette.marcaSuave,
      cursor: "pointer",
    },
    "& .rbc-agenda-date-cell, & .rbc-agenda-time-cell": {
      whiteSpace: "nowrap",
      color: theme.palette.tintaSuave,
      fontSize: 12,
    },
    "& .rbc-agenda-empty": {
      padding: theme.spacing(4),
      color: theme.palette.tintaFraca,
      textAlign: "center",
    },
  },

  /*
   * A altura era `500` cravada no componente: num monitor de 1080p sobrava
   * metade do papel em branco enquanto as células do mês, espremidas em 500px,
   * mostravam dois compromissos e "+6 mais". Agora ele preenche o que houver.
   *
   * O `minHeight` é o piso — abaixo dele (celular deitado, janela baixa) o
   * papel rola em vez de esmagar a grade a 40px por dia.
   */
  calendario: {
    flex: 1,
    minHeight: 520,
    display: "flex",
    flexDirection: "column",
    "& > .rbc-calendar": { flex: 1, minHeight: 0 },
  },
}));

const Schedules = () => {
  const localizer = createMomentLocalizer();
  const classes = useStyles();
  const theme = useTheme();
  // `noSsr` para o valor já valer no PRIMEIRO render: sem ele a tela abriria no
  // mês mesmo no celular e só corrigiria depois, com o calendário piscando.
  const telaPequena = useMediaQuery(theme.breakpoints.down("xs"), {
    noSsr: true,
  });
  const history = useHistory();

  const { user } = useContext(AuthContext);

  const [loading, setLoading] = useState(false);
  const [pageNumber, setPageNumber] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [selectedSchedule, setSelectedSchedule] = useState(null);
  const [deletingSchedule, setDeletingSchedule] = useState(null);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [searchParam, setSearchParam] = useState("");
  const [schedules, dispatch] = useReducer(reducer, []);
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [contactId, setContactId] = useState(+getUrlParam("contactId"));

  // Agenda do Google (leitura). Fica separada dos disparos: vem de outra fonte,
  // não é paginada e é refeita a cada faixa de datas que o usuário abre.
  const [googleEvents, setGoogleEvents] = useState([]);
  const [google, setGoogle] = useState({
    conectado: false,
    calendarId: null,
    podeMarcarCompromisso: false,
  });
  const [intervalo, setIntervalo] = useState(intervaloInicial);
  const [eventoAberto, setEventoAberto] = useState(null);

  // `null` = fechado; objeto vazio = novo compromisso; evento = edição.
  const [compromisso, setCompromisso] = useState(null);
  const [excluindoCompromisso, setExcluindoCompromisso] = useState(null);

  const fetchSchedules = useCallback(async () => {
    try {
      const { data } = await api.get("/schedules/", {
        params: { searchParam, pageNumber },
      });

      dispatch({ type: "LOAD_SCHEDULES", payload: data.schedules });
      setHasMore(data.hasMore);
      setLoading(false);
    } catch (err) {
      toastError(err);
    }
  }, [searchParam, pageNumber]);

  const handleOpenScheduleModalFromContactId = useCallback(() => {
    if (contactId) {
      handleOpenScheduleModal();
    }
  }, [contactId]);

  /*
   * Eventos da agenda, só da faixa visível — pedir a agenda inteira do cliente
   * ao Google a cada abertura da tela seria caro e desnecessário.
   *
   * O intervalo é guardado como string ISO de propósito: é o que permite pô-lo
   * nas dependências. Com objetos `Date`, a referência nova a cada render
   * dispararia o efeito sem parar (a mesma armadilha que já derrubou a aba
   * Aguardando em TicketsManagerTabs).
   */
  /*
   * Só a resposta do ÚLTIMO pedido vale.
   *
   * Navegar rápido entre meses dispara buscas que podem voltar fora de ordem, e
   * a que chega atrasada pintaria o mês errado. O contador substitui a antiga
   * bandeira de "efeito ainda montado" porque agora a busca também é chamada à
   * mão — depois de marcar, editar ou excluir um compromisso —, e ali não há
   * limpeza de efeito para desligar nada.
   */
  const pedidoDaAgendaRef = useRef(0);

  /*
   * O "+N mais" do mês era CORTADO no fim da célula (o dia 16 de setembro de
   * 2026 mostrava quatro compromissos e o "+1 mais" pela metade, escondido
   * atrás da linha seguinte).
   *
   * A causa é como o react-big-calendar decide quantos chips cabem: ele mede a
   * célula UMA vez, no mount, e só remede no `resize` da janela ou ao trocar
   * de mês. Mas a célula muda de altura sem a janela mudar — o e-mail da conta
   * conectada aparece sob o seletor de agenda quando ela carrega, a sidebar
   * recolhe, o subtítulo ganha a contagem da agenda — e o papel encolhe alguns
   * pixels. O limite medido antes continua valendo, e o último chip sobra.
   *
   * O observador dispara o mesmo `resize` que a biblioteca já escuta, sempre
   * que o CONTAINER do calendário muda de tamanho, por qualquer motivo.
   */
  const calendarioRef = useRef(null);
  useEffect(() => {
    const alvo = calendarioRef.current;
    if (!alvo || typeof ResizeObserver === "undefined") return undefined;

    let ultimaAltura = alvo.getBoundingClientRect().height;
    const observador = new ResizeObserver((entradas) => {
      const altura = entradas[0]?.contentRect?.height;
      if (altura === undefined || altura === ultimaAltura) return;
      ultimaAltura = altura;
      window.dispatchEvent(new Event("resize"));
    });
    observador.observe(alvo);
    return () => observador.disconnect();
  }, []);

  const buscarEventosDaAgenda = useCallback(async () => {
    if (!google.conectado) {
      setGoogleEvents([]);
      return;
    }

    const meuPedido = pedidoDaAgendaRef.current + 1;
    pedidoDaAgendaRef.current = meuPedido;

    try {
      const { data } = await api.get("/google-calendar/events", {
        params: { start: intervalo.start, end: intervalo.end },
      });
      if (pedidoDaAgendaRef.current === meuPedido) {
        setGoogleEvents(data.events || []);
      }
    } catch (err) {
      // A agenda é acessório da tela: os agendamentos do CRM continuam ali.
      if (pedidoDaAgendaRef.current === meuPedido) setGoogleEvents([]);
      toastError(err);
    }
    // `calendarId` entra nas dependências para que trocar de agenda refaça a
    // busca na hora — sem ele, a tela continuaria mostrando a agenda anterior
    // até alguém navegar de mês.
  }, [google.conectado, google.calendarId, intervalo.start, intervalo.end]);

  useEffect(() => {
    buscarEventosDaAgenda();
  }, [buscarEventosDaAgenda]);

  const handleRangeChange = useCallback((range) => {
    const novo = normalizarIntervalo(range);
    if (!novo) return;
    // Só troca se mudou de verdade: o calendário reavisa a mesma faixa em
    // algumas interações, e trocar por igual refaria a busca à toa.
    setIntervalo((atual) =>
      atual.start === novo.start && atual.end === novo.end ? atual : novo
    );
  }, []);

  /*
   * Clicar no chip: compromisso do Google abre o detalhe (somente leitura),
   * disparo do CRM abre a edição.
   *
   * Antes, clicar não fazia nada — os ícones de editar/excluir só aparecem no
   * hover e são alvos minúsculos dentro do chip.
   */
  const handleSelectEvent = useCallback((event) => {
    if (event.origem === "google") {
      setEventoAberto(event.google);
      return;
    }
    if (event.schedule) {
      setSelectedSchedule(event.schedule);
      setScheduleModalOpen(true);
    }
  }, []);

  const handleGoogleChange = useCallback((status) => {
    setGoogle({
      conectado: Boolean(status?.conectado),
      calendarId: status?.calendarId || null,
      // Quem decide se dá para marcar é o SERVIDOR, olhando os escopos que a
      // conta concedeu. A tela recebe só o booleano — os escopos não saem por
      // API, mesma regra do refresh token.
      podeMarcarCompromisso: Boolean(status?.podeMarcarCompromisso),
    });
  }, []);

  const handleNovoCompromisso = () => setCompromisso({});

  const handleEditarCompromisso = (evento) => {
    setEventoAberto(null);
    setCompromisso(evento);
  };

  const handleExcluirCompromisso = async () => {
    const alvo = excluindoCompromisso;
    setExcluindoCompromisso(null);
    if (!alvo) return;

    try {
      await api.delete(
        `/google-calendar/events/${encodeURIComponent(alvo.id)}`
      );
      toast.success("Compromisso excluído da agenda.");
      setEventoAberto(null);
      await buscarEventosDaAgenda();
    } catch (err) {
      toastError(err);
    }
  };

  const socketManager = useContext(SocketContext);

  useEffect(() => {
    dispatch({ type: "RESET" });
    setPageNumber(1);
  }, [searchParam]);

  useEffect(() => {
    setLoading(true);
    const delayDebounceFn = setTimeout(() => {
      fetchSchedules();
    }, 500);
    return () => clearTimeout(delayDebounceFn);
  }, [
    searchParam,
    pageNumber,
    contactId,
    fetchSchedules,
    handleOpenScheduleModalFromContactId,
  ]);

  useEffect(() => {
    handleOpenScheduleModalFromContactId();
    const socket = socketManager.getSocket(user.companyId);

    socket.on(`company${user.companyId}-schedule`, (data) => {
      if (data.action === "update" || data.action === "create") {
        dispatch({ type: "UPDATE_SCHEDULES", payload: data.schedule });
      }

      if (data.action === "delete") {
        dispatch({ type: "DELETE_SCHEDULE", payload: +data.scheduleId });
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [handleOpenScheduleModalFromContactId, socketManager, user]);

  /*
   * O calendário precisa de TODOS os disparos para pintar o mês, e a API pagina
   * de 20 em 20. Até aqui o gatilho da página seguinte era a ROLAGEM do papel —
   * e com o calendário preenchendo a área, papel nenhum rola: a partir do 21º
   * disparo os demais simplesmente não apareceriam, sem erro em lugar nenhum.
   * É a mesma armadilha já documentada na paginação do `MessagesList`.
   *
   * Falha na busca não deixa o laço girando: `fetchSchedules` só desliga o
   * `loading` no sucesso, então o erro para a sequência em vez de repeti-la.
   */
  useEffect(() => {
    if (hasMore && !loading) {
      setPageNumber((anterior) => anterior + 1);
    }
  }, [hasMore, loading]);

  const cleanContact = () => {
    setContactId("");
  };

  const handleOpenScheduleModal = () => {
    setSelectedSchedule(null);
    setScheduleModalOpen(true);
  };

  const handleCloseScheduleModal = () => {
    setSelectedSchedule(null);
    setScheduleModalOpen(false);
  };

  const handleSearch = (event) => {
    setSearchParam(event.target.value.toLowerCase());
  };

  const handleEditSchedule = (schedule) => {
    setSelectedSchedule(schedule);
    setScheduleModalOpen(true);
  };

  const handleDeleteSchedule = async (scheduleId) => {
    try {
      await api.delete(`/schedules/${scheduleId}`);
      toast.success(i18n.t("schedules.toasts.deleted"));
    } catch (err) {
      toastError(err);
    }
    setDeletingSchedule(null);
    setSearchParam("");
    setPageNumber(1);

    dispatch({ type: "RESET" });
    setPageNumber(1);
    await fetchSchedules();
  };

  return (
    <MainContainer>
      <ConfirmationModal
        title={
          deletingSchedule &&
          `${i18n.t("schedules.confirmationModal.deleteTitle")}`
        }
        open={confirmModalOpen}
        onClose={() => setConfirmModalOpen(false)}
        onConfirm={() => handleDeleteSchedule(deletingSchedule.id)}
      >
        {i18n.t("schedules.confirmationModal.deleteMessage")}
      </ConfirmationModal>
      <ScheduleModal
        open={scheduleModalOpen}
        onClose={handleCloseScheduleModal}
        reload={fetchSchedules}
        aria-labelledby="form-dialog-title"
        scheduleId={selectedSchedule && selectedSchedule.id}
        contactId={contactId}
        cleanContact={cleanContact}
      />
      <GoogleEventModal
        open={Boolean(eventoAberto)}
        evento={eventoAberto}
        onClose={() => setEventoAberto(null)}
        podeEditar={google.podeMarcarCompromisso}
        onEditar={handleEditarCompromisso}
        onExcluir={(evento) => setExcluindoCompromisso(evento)}
      />
      <AppointmentModal
        open={Boolean(compromisso)}
        evento={compromisso}
        onClose={() => setCompromisso(null)}
        aoSalvar={buscarEventosDaAgenda}
      />
      <ConfirmationModal
        title="Excluir compromisso da agenda?"
        open={Boolean(excluindoCompromisso)}
        onClose={() => setExcluindoCompromisso(null)}
        onConfirm={handleExcluirCompromisso}
      >
        {`"${
          excluindoCompromisso?.title || ""
        }" será removido da agenda do Google. Isso não tem volta por aqui.`}
      </ConfirmationModal>
      <MainHeader>
        {/* O número saiu do título e virou legenda com as DUAS contagens.
            Com a agenda ligada, "Agendamentos (0)" ao lado de dezenas de
            compromissos na tela lia como erro — o zero era verdade, mas contava
            só os disparos do CRM. */}
        <Title
          subtitle={[
            `${schedules.length} ${
              schedules.length === 1 ? "disparo agendado" : "disparos agendados"
            }`,
            google.conectado &&
              `${googleEvents.length} ${
                googleEvents.length === 1 ? "compromisso" : "compromissos"
              } da agenda no período`,
          ]
            .filter(Boolean)
            .join(" · ")}
        >
          {i18n.t("schedules.title")}
        </Title>
        <MainHeaderButtonsWrapper>
          <GoogleCalendarConnect onChange={handleGoogleChange} />
          <TextField
            variant="outlined"
            size="small"
            placeholder={i18n.t("contacts.searchPlaceholder")}
            type="search"
            value={searchParam}
            onChange={handleSearch}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" color="disabled" />
                </InputAdornment>
              ),
            }}
          />
          {/* Ação SECUNDÁRIA: uma ação primária por tela, e nesta ela é o
              disparo agendado, que é do que a tela trata. O ícone compensa o
              recuo visual do `outlined` — a mesma régua das 24 telas de
              listagem.

              O botão só existe com a agenda conectada COM escrita: mostrá-lo
              para quem conectou antes de 2026-08-20 seria oferecer um clique
              que volta 403. */}
          {google.conectado && google.podeMarcarCompromisso && (
            <Button
              variant="outlined"
              color="primary"
              startIcon={<EventAvailableOutlinedIcon />}
              onClick={handleNovoCompromisso}
            >
              Novo compromisso
            </Button>
          )}
          <Button
            variant="contained"
            color="primary"
            onClick={handleOpenScheduleModal}
          >
            {i18n.t("schedules.buttons.add")}
          </Button>
        </MainHeaderButtonsWrapper>
      </MainHeader>
      <Paper className={classes.mainPaper} variant="outlined">
        <div className={classes.calendario} ref={calendarioRef}>
          <Calendar
            messages={defaultMessages}
            formats={{
              agendaDateFormat: "DD/MM ddd",
              // "segunda-feira" em 1/7 da largura do celular quebra em três
              // linhas e come a altura das células.
              weekdayFormat: telaPequena ? "ddd" : "dddd",
            }}
            localizer={localizer}
            /* Duas fontes no mesmo calendário: os disparos do CRM e, se a agenda
               estiver conectada, os compromissos do Google (somente leitura). */
            events={[
              ...schedules.map((schedule) => ({
                origem: "crm",
                schedule,
                tooltip: `Disparo para ${schedule.contact?.name || ""}`.trim(),
                // Texto puro, para a AGENDA (que renderiza sem o chip) e para
                // qualquer lugar que precise do título sem JSX.
                titleText: `${horaDoEvento(schedule.sendAt)} · ${
                  schedule.contact?.name || ""
                }`.trim(),
                title: (
                  <div className="event-container">
                    <div style={eventTitleStyle}>
                      <span className="event-hour">
                        {horaDoEvento(schedule.sendAt)}
                      </span>
                      {schedule.contact?.name}
                    </div>
                    {/* `stopPropagation` porque o clique no ícone borbulha para
                        o chip: sem ele, excluir também abria o modal de edição
                        do disparo que acabou de ser removido. */}
                    <DeleteOutlineIcon
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeletingSchedule(schedule);
                        setConfirmModalOpen(true);
                      }}
                      className="delete-icon"
                    />
                    <EditIcon
                      onClick={(e) => {
                        e.stopPropagation();
                        handleEditSchedule(schedule);
                      }}
                      className="edit-icon"
                    />
                  </div>
                ),
                start: new Date(schedule.sendAt),
                end: new Date(schedule.sendAt),
              })),
              ...googleEvents.map((evento) => ({
                origem: "google",
                google: evento,
                tooltip: [evento.title, evento.location]
                  .filter(Boolean)
                  .join(" — "),
                titleText: evento.title,
                title: (
                  <div style={eventTitleStyle}>
                    {!evento.allDay && (
                      <span className="event-hour">
                        {horaDoEvento(evento.start)}
                      </span>
                    )}
                    {evento.title}
                  </div>
                ),
                start: new Date(evento.start),
                // Dia inteiro no Google termina no dia SEGUINTE (fim exclusivo).
                // Sem descontar, um compromisso de um dia pintaria dois.
                end: evento.allDay
                  ? fimRealDeDiaInteiro(evento.end).endOf("day").toDate()
                  : new Date(evento.end),
                allDay: evento.allDay,
              })),
            ]}
            onSelectEvent={handleSelectEvent}
            onRangeChange={handleRangeChange}
            components={componentesDoCalendario}
            /* No celular a grade do mês tem sete colunas de ~45px: nela um dia
               com três compromissos mostra "+3 mais" e mais nada. A lista abre
               como visão inicial ali, e continua sendo escolha do usuário
               depois — trocar de visão não é revertido a cada render. */
            defaultView={telaPequena ? "agenda" : "month"}
            /* "+N mais" abre um balão com o dia inteiro, em vez de trocar a
               tela pela visão de dia: o mês continua à vista, que é o contexto
               de quem estava procurando o compromisso. */
            popup
            /* Sem isto o título vira "[object Object]" no atributo `title` do
               chip, porque o título é JSX e não texto. */
            tooltipAccessor={(event) => event.tooltip || null}
            /* Um disparo prestes a sair e um compromisso da agenda não podem ser
               desenhados iguais: o primeiro é ação do CRM (roxo), o segundo é
               informação de fora (tinta sobre creme).
               A `className` viaja junto porque na visão AGENDA a biblioteca
               aplica isto no `<tr>` inteiro — lá a cor vira um fio lateral. */
            eventPropGetter={(event) =>
              event.origem === "google"
                ? {
                    className: "evento-google",
                    style: {
                      backgroundColor: theme.palette.superficie2,
                      color: theme.palette.text.primary,
                      border: `1px solid ${theme.palette.borda}`,
                      borderLeft: `3px solid ${theme.palette.tintaSuave}`,
                    },
                  }
                : {
                    className: "evento-crm",
                    style: {
                      backgroundColor: theme.palette.primary.main,
                      borderColor: theme.palette.primary.main,
                      color: theme.palette.primary.contrastText,
                    },
                  }
            }
            startAccessor="start"
            endAccessor="end"
          />
        </div>
      </Paper>
    </MainContainer>
  );
};

export default Schedules;