import React, {
  useState,
  useEffect,
  useReducer,
  useCallback,
  useContext,
  useRef,
} from "react";
import { toast } from "react-toastify";

import { makeStyles, useTheme } from "@material-ui/core/styles";
import useMediaQuery from "@material-ui/core/useMediaQuery";
import CircularProgress from "@material-ui/core/CircularProgress";
import ServiceOrderCards from "../../components/ServiceOrderCards";
import Paper from "@material-ui/core/Paper";
import Button from "@material-ui/core/Button";
import Table from "@material-ui/core/Table";
import TableBody from "@material-ui/core/TableBody";
import TableCell from "@material-ui/core/TableCell";
import TableHead from "@material-ui/core/TableHead";
import TableRow from "@material-ui/core/TableRow";
import IconButton from "@material-ui/core/IconButton";
import TextField from "@material-ui/core/TextField";
import InputAdornment from "@material-ui/core/InputAdornment";
import MenuItem from "@material-ui/core/MenuItem";
import Menu from "@material-ui/core/Menu";
import ListItemIcon from "@material-ui/core/ListItemIcon";
import ListItemText from "@material-ui/core/ListItemText";
import SettingsOutlinedIcon from "@material-ui/icons/SettingsOutlined";
import FilterListIcon from "@material-ui/icons/FilterList";
import Badge from "@material-ui/core/Badge";
import ArrowDropDownIcon from "@material-ui/icons/ArrowDropDown";
import Chip from "@material-ui/core/Chip";
import Tooltip from "@material-ui/core/Tooltip";
import SearchIcon from "@material-ui/icons/Search";
import EditIcon from "@material-ui/icons/Edit";
import DeleteOutlineIcon from "@material-ui/icons/DeleteOutline";
import PictureAsPdfIcon from "@material-ui/icons/PictureAsPdf";
import PrintOutlinedIcon from "@material-ui/icons/PrintOutlined";
import SendIcon from "@material-ui/icons/Send";
import NotificationsActiveIcon from "@material-ui/icons/NotificationsActive";
import ImageOutlinedIcon from "@material-ui/icons/ImageOutlined";
import LinkOutlinedIcon from "@material-ui/icons/LinkOutlined";

import MainContainer from "../../components/MainContainer";
import ServiceOrderBoard from "../../components/ServiceOrderBoard";
import ToggleButton from "@material-ui/lab/ToggleButton";
import ToggleButtonGroup from "@material-ui/lab/ToggleButtonGroup";
import ViewListOutlinedIcon from "@material-ui/icons/ViewListOutlined";
import ViewColumnOutlinedIcon from "@material-ui/icons/ViewColumnOutlined";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import Title from "../../components/Title";
import SearchOutlinedIcon from "@material-ui/icons/SearchOutlined";
import DescriptionOutlinedIcon from "@material-ui/icons/DescriptionOutlined";
import EmptyState from "../../components/EmptyState";
import TableRowSkeleton from "../../components/TableRowSkeleton";
import ConfirmationModal from "../../components/ConfirmationModal";
import ServiceOrderModal from "../../components/ServiceOrderModal";
import { useLocation } from "react-router-dom";
import ServiceOrderSendResult from "../../components/ServiceOrderSendResult";
import ServiceOrderNotificationsModal from "../../components/ServiceOrderNotificationsModal";
import ServiceOrderLogoModal from "../../components/ServiceOrderLogoModal";
import ServiceOrderTvModal from "../../components/ServiceOrderTvModal";
import TvOutlinedIcon from "@material-ui/icons/TvOutlined";
import LabelOutlinedIcon from "@material-ui/icons/LabelOutlined";
import ServiceOrderSituationsModal from "../../components/ServiceOrderSituationsModal";
import ServiceOrderLabelModal from "../../components/ServiceOrderLabelModal";
import ServiceOrderScanDialog from "../../components/ServiceOrderScanDialog";
import ViewWeekOutlinedIcon from "@material-ui/icons/ViewWeekOutlined";
import ServiceOrderTermsModal from "../../components/ServiceOrderTermsModal";
import MaposIntegrationModal from "../../components/MaposIntegrationModal";

import api from "../../services/api";
import toastError from "../../errors/toastError";
import { SocketContext } from "../../context/Socket/SocketContext";
import { AuthContext } from "../../context/Auth/AuthContext";
import {
  fetchSituacoes,
  opcoesDeSituacao,
  rotuloDaOs,
  corDaOs,
  formatMoney,
  formatOrderNumber,
  openServiceOrderPdf,
  enviarOrdemDeServico,
  garantiaRestante,
  quemAbriuAOs,
} from "../../helpers/serviceOrders";

const reducer = (state, action) => {
  if (action.type === "LOAD_ORDERS") {
    const orders = action.payload;
    const newOrders = [];

    orders.forEach((order) => {
      const index = state.findIndex((s) => s.id === order.id);
      if (index !== -1) {
        state[index] = order;
      } else {
        newOrders.push(order);
      }
    });

    return [...state, ...newOrders];
  }

  if (action.type === "UPDATE_ORDER") {
    const order = action.payload;
    const index = state.findIndex((s) => s.id === order.id);

    if (index !== -1) {
      state[index] = order;
      return [...state];
    }
    return [order, ...state];
  }

  if (action.type === "DELETE_ORDER") {
    const orderId = action.payload;
    const index = state.findIndex((s) => s.id === orderId);
    if (index !== -1) {
      state.splice(index, 1);
    }
    return [...state];
  }

  if (action.type === "RESET") {
    return [];
  }

  return state;
};

// O mesmo corte nas duas pontas: cartões e filtros recolhidos abaixo de
// 1100px, tabela e filtros à vista a partir dele.
const COMPACTO = "(max-width:1099.95px)";
const LARGO = "@media (min-width:1100px)";

const useStyles = makeStyles((theme) => ({
  mainPaper: {
    flex: 1,
    padding: theme.spacing(1),
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  filter: {
    width: 150,
  },
  // Celular com os filtros recolhidos: sai da tela, continua montado (o
  // estado dos filtros mora na página e segue valendo na lista).
  escondido: {
    display: "none !important",
  },
  // O ícone de filtros só existe abaixo de 1100px (celular e tablet, iPad
  // deitado incluso): no computador os filtros cabem e não há o que recolher.
  botaoFiltros: {
    flex: "none !important",
    minWidth: 0,
    padding: "5px 10px",
    [LARGO]: {
      display: "none",
    },
  },
  // O quadro rola na horizontal por conta própria; a Paper só o emoldura. Sem
  // `minHeight: 0` a coluna não consegue encolher abaixo do próprio conteúdo e
  // a rolagem vertical dela vaza para a página — a mesma armadilha de flexbox
  // já documentada no `boardWrap` do Kanban.
  // O quadro fica direto sobre a página, como o Kanban de atendimentos —
  // sem moldura de Paper em volta.
  quadroPaper: {
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
}));

/*
 * O prazo da entrega na linha da lista: a previsão é um DIA (input date,
 * gravado como meia-noite UTC), então compara a parte de data com o dia de
 * hoje no navegador. Só para O.S. que ainda está na loja.
 */
const ENCERRADAS = ["concluido", "reprovado", "sem_reparo"];
const prazoDaOs = (order, agora = new Date()) => {
  if (!order?.deliveryForecast || ENCERRADAS.includes(order.status)) return null;
  const dia = String(order.deliveryForecast).slice(0, 10);
  const [a, m, d] = dia.split("-").map(Number);
  if (!a || !m || !d) return null;
  const alvo = Date.UTC(a, m - 1, d);
  const hoje = Date.UTC(agora.getFullYear(), agora.getMonth(), agora.getDate());
  const dias = Math.round((alvo - hoje) / 86400000);
  const data = `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
  if (dias < 0) return { texto: `prazo ${data} · atrasada ${-dias}d`, cor: "#B91C1C" };
  if (dias === 0) return { texto: `prazo ${data} · vence hoje`, cor: "#B45309" };
  if (dias === 1) return { texto: `prazo ${data} · vence amanhã`, cor: "#B45309" };
  return { texto: `prazo ${data}` };
};

const ServiceOrders = () => {
  const classes = useStyles();
  // Abaixo de 1100px (celular e tablet, iPad deitado incluso) a lista vira
  // cartões (ServiceOrderCards): a tabela de oito colunas mostrava três no
  // celular e, no tablet, espremia cliente e situação em três linhas por O.S.
  // e cortava a coluna de ações.
  const compacto = useMediaQuery(COMPACTO);
  // No celular os filtros (situação, tipo, técnico, prazo, aguardando peça,
  // lista/quadro e Configurar) ocupavam a tela inteira antes da primeira O.S.
  // Ficam atrás de um ícone; visíveis só busca, Bipar e "Nova O.S.".
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const { user } = useContext(AuthContext);
  const socketManager = useContext(SocketContext);

  const [orders, dispatch] = useReducer(reducer, []);
  const [loading, setLoading] = useState(false);
  const [pageNumber, setPageNumber] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [searchParam, setSearchParam] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  // Só as O.S. marcadas como "aguardando peça". Vale na lista e no quadro.
  const [aguardandoPeca, setAguardandoPeca] = useState(false);
  // Tipo da O.S.: "" = todas, "assistencia" ou "pelicula". Vale na lista e no quadro.
  const [tipoFiltro, setTipoFiltro] = useState("");
  // Técnico da bancada ("" = todos, "nenhum" = sem técnico) e prazo da entrega.
  const [tecnicoFiltro, setTecnicoFiltro] = useState("");
  const [prazoFiltro, setPrazoFiltro] = useState("");
  const [tecnicos, setTecnicos] = useState([]);
  // Tipo da O.S. nova escolhida no menu do botão "Nova O.S.".
  const [novoTipo, setNovoTipo] = useState("assistencia");
  const [menuNova, setMenuNova] = useState(null);
  // O.S. cuja etiqueta está sendo impressa (null = diálogo fechado).
  const [etiquetaOrder, setEtiquetaOrder] = useState(null);
  // Campo "Bipar": o leitor de código de barras digita o número e dá Enter.
  const [bipado, setBipado] = useState("");
  const [bipando, setBipando] = useState(false);
  const [scanOrder, setScanOrder] = useState(null);
  const biparRef = useRef(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [deletingOrder, setDeletingOrder] = useState(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [logoOpen, setLogoOpen] = useState(false);
  const [tvOpen, setTvOpen] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [situacoesOpen, setSituacoesOpen] = useState(false);
  // Situações criadas pela empresa (2026-12-03): entram no filtro da lista.
  const [situacoes, setSituacoes] = useState([]);
  const [inforosOpen, setInforosOpen] = useState(false);
  const [menuConfig, setMenuConfig] = useState(null);
  // Quando o envio não deu: a frase e o link público, num diálogo.
  const [resultadoDoEnvio, setResultadoDoEnvio] = useState(null);

  /*
   * Lista ou quadro. A escolha fica no navegador: quem trabalha no quadro o dia
   * inteiro nao quer reabrir a tela na lista a cada visita.
   */
  const [visao, setVisao] = useState(
    () => window.localStorage.getItem("serviceOrdersView") || "lista"
  );
  useEffect(() => {
    window.localStorage.setItem("serviceOrdersView", visao);
  }, [visao]);

  // O quadro se recarrega sozinho; a pagina so aciona quando algo muda fora
  // dele (socket, ou uma O.S. salva no modal).
  const recarregarQuadro = useRef(null);

  const fetchOrders = useCallback(async () => {
    try {
      const { data } = await api.get("/service-orders", {
        params: {
          searchParam,
          status: statusFilter,
          pageNumber,
          ...(aguardandoPeca ? { aguardandoPeca: true } : {}),
          ...(tipoFiltro ? { tipo: tipoFiltro } : {}),
          ...(tecnicoFiltro ? { tecnicoId: tecnicoFiltro } : {}),
          ...(prazoFiltro ? { prazo: prazoFiltro } : {}),
        },
      });
      dispatch({ type: "LOAD_ORDERS", payload: data.serviceOrders });
      setHasMore(data.hasMore);
    } catch (err) {
      toastError(err);
    } finally {
      setLoading(false);
    }
  }, [searchParam, statusFilter, aguardandoPeca, tipoFiltro, tecnicoFiltro, prazoFiltro, pageNumber]);

  useEffect(() => {
    dispatch({ type: "RESET" });
    setPageNumber(1);
  }, [searchParam, statusFilter, aguardandoPeca, tipoFiltro, tecnicoFiltro, prazoFiltro]);

  useEffect(() => {
    api
      .get("/users", { params: { pageNumber: 1 } })
      .then(({ data }) => setTecnicos(data.users || []))
      .catch(() => setTecnicos([]));
  }, []);

  useEffect(() => {
    setLoading(true);
    const delayDebounceFn = setTimeout(() => {
      fetchOrders();
    }, 500);
    return () => clearTimeout(delayDebounceFn);
  }, [searchParam, statusFilter, aguardandoPeca, tipoFiltro, tecnicoFiltro, prazoFiltro, pageNumber, fetchOrders]);

  useEffect(() => {
    const socket = socketManager.getSocket(user.companyId);

    const lerSituacoes = () =>
      fetchSituacoes()
        .then(setSituacoes)
        .catch(() => setSituacoes([]));
    lerSituacoes();
    // Situação criada, renomeada ou apagada: o filtro e o quadro mudam.
    socket.on(`company-${user.companyId}-serviceOrderSituation`, () => {
      lerSituacoes();
      if (recarregarQuadro.current) recarregarQuadro.current();
    });

    socket.on(`company-${user.companyId}-serviceOrder`, (data) => {
      if (data.action === "create" || data.action === "update") {
        dispatch({ type: "UPDATE_ORDER", payload: data.record });
      }
      if (data.action === "delete") {
        dispatch({ type: "DELETE_ORDER", payload: +data.record.id });
      }
      // O quadro agrupa por status, entao qualquer mudanca pode trocar um
      // cartao de coluna — ele recarrega inteiro em vez de tentar adivinhar.
      if (recarregarQuadro.current) recarregarQuadro.current();
    });

    return () => {
      socket.disconnect();
    };
  }, [socketManager, user]);

  // `?os=<id>` abre aquela O.S. — é o link da tela de Notas fiscais.
  const location = useLocation();
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("os");
    if (id && /^\d+$/.test(id)) {
      setSelectedOrderId(Number(id));
      setModalOpen(true);
    }
  }, [location.search]);

  const handleOpenModal = (orderId = null, tipo = "assistencia") => {
    setNovoTipo(tipo);
    setSelectedOrderId(orderId);
    setModalOpen(true);
  };

  const handleCloseModal = () => {
    setSelectedOrderId(null);
    setModalOpen(false);
  };

  const handleDelete = async (orderId) => {
    try {
      await api.delete(`/service-orders/${orderId}`);
      toast.success("Ordem de serviço removida.");
      dispatch({ type: "DELETE_ORDER", payload: orderId });
    } catch (err) {
      toastError(err);
    }
    setDeletingOrder(null);
  };

  const handlePdf = async (order) => {
    try {
      await openServiceOrderPdf(order.id, order.number);
    } catch (err) {
      toastError(err);
    }
  };

  const handleSend = async (order) => {
    try {
      /*
       * A rota responde 200 mesmo quando não deu — janela de 24h fechada,
       * telefone pela metade. Olhar só o `catch` era o que fazia esta tela
       * anunciar "enviada ao cliente" para uma O.S. que não saiu.
       */
      const resultado = await enviarOrdemDeServico(order.id);

      if (resultado.ok) {
        toast.success(
          resultado.via === "template"
            ? "O.S. enviada por template — o cliente estava fora da janela de 24h."
            : "Ordem de serviço enviada ao cliente."
        );
        // O envio pode ter descoberto (ou criado) o contato. Quem atualiza a
        // linha é o socket `serviceOrder`, que o backend emite depois de gravar
        // o vínculo — o mesmo caminho de qualquer outra edição de O.S.
        return;
      }

      setResultadoDoEnvio(resultado);
    } catch (err) {
      toastError(err);
    }
  };

  // Devolve o foco ao campo depois de tratar a bipagem, para a próxima leitura
  // cair nele sem ninguém clicar. O atraso deixa o diálogo terminar de fechar.
  const focarBipar = () => {
    setTimeout(() => biparRef.current && biparRef.current.focus(), 150);
  };

  /*
   * Bipagem da etiqueta (2026-11-30). O código de barras guarda só os dígitos
   * do número. A busca da lista já casa uma palavra só de dígitos com o número
   * EXATO da O.S. — mas também acha o mesmo trecho em telefone, série etc.,
   * então a O.S. certa pode não estar na 1ª página. Como a lista vem por
   * número decrescente, dá para parar assim que a página passa do número.
   */
  const handleBipar = async () => {
    const digitos = bipado.replace(/\D/g, "");
    setBipado("");
    if (!digitos || bipando) return;
    const numero = Number(digitos);
    if (!numero) return;

    setBipando(true);
    try {
      let achada = null;
      for (let pagina = 1; pagina <= 10 && !achada; pagina += 1) {
        const { data } = await api.get("/service-orders", {
          params: { searchParam: String(numero), pageNumber: pagina },
        });
        const lista = data.serviceOrders || [];
        achada = lista.find((o) => Number(o.number) === numero) || null;
        const ultima = lista[lista.length - 1];
        if (!data.hasMore || !ultima || Number(ultima.number) < numero) break;
      }

      if (achada) {
        setScanOrder(achada);
      } else {
        toast.warn(`O.S. ${numero} não encontrada`);
        focarBipar();
      }
    } catch (err) {
      toastError(err);
      focarBipar();
    } finally {
      setBipando(false);
    }
  };

  const handleScroll = (e) => {
    if (!hasMore || loading) return;
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    if (scrollHeight - (scrollTop + 100) < clientHeight) {
      setPageNumber((prev) => prev + 1);
    }
  };

  const filtrosAtivos = [
    visao === "lista" && statusFilter,
    tipoFiltro,
    tecnicoFiltro,
    prazoFiltro,
    aguardandoPeca,
  ].filter(Boolean).length;
  const esconder = compacto && !filtrosAbertos ? classes.escondido : "";

  return (
    <MainContainer maxWidth={visao === "quadro" ? false : undefined}>
      <ConfirmationModal
        title={
          deletingOrder &&
          `Excluir a O.S. nº ${formatOrderNumber(deletingOrder.number)}?`
        }
        open={confirmOpen}
        onClose={setConfirmOpen}
        onConfirm={() => handleDelete(deletingOrder.id)}
      >
        Esta ação não pode ser desfeita. O orçamento e o histórico da ordem
        também serão apagados.
      </ConfirmationModal>

      <ServiceOrderSendResult
        resultado={resultadoDoEnvio}
        onClose={() => setResultadoDoEnvio(null)}
      />

      <ServiceOrderModal
        open={modalOpen}
        onClose={handleCloseModal}
        serviceOrderId={selectedOrderId}
        initialData={selectedOrderId ? undefined : { kind: novoTipo }}
        onSaved={(order) => {
          dispatch({ type: "UPDATE_ORDER", payload: order });
          if (recarregarQuadro.current) recarregarQuadro.current();
        }}
      />

      <ServiceOrderNotificationsModal
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
      />

      <MaposIntegrationModal
        open={inforosOpen}
        onClose={() => setInforosOpen(false)}
      />

      <ServiceOrderSituationsModal
        open={situacoesOpen}
        onClose={() => setSituacoesOpen(false)}
      />
      <ServiceOrderTermsModal
        open={termsOpen}
        onClose={() => setTermsOpen(false)}
      />
      <ServiceOrderTvModal open={tvOpen} onClose={() => setTvOpen(false)} />
      <ServiceOrderLogoModal
        open={logoOpen}
        onClose={() => setLogoOpen(false)}
      />
      <ServiceOrderLabelModal
        order={etiquetaOrder}
        nomeDaLoja={user?.company?.name}
        onClose={() => setEtiquetaOrder(null)}
      />
      <ServiceOrderScanDialog
        order={scanOrder}
        onClose={() => {
          setScanOrder(null);
          focarBipar();
        }}
        onOpenOrder={(order) => {
          setScanOrder(null);
          handleOpenModal(order.id);
        }}
        onPrintLabel={(order) => {
          setScanOrder(null);
          setEtiquetaOrder(order);
        }}
      />

      <MainHeader>
        <Title>Ordens de Serviço</Title>
        <MainHeaderButtonsWrapper quebrar>
          {/* O leitor de código de barras "digita" o número e dá Enter. No
              celular/tablet abre o teclado numérico para digitar à mão. */}
          <TextField
            variant="outlined"
            size="small"
            style={{ width: 170 }}
            placeholder="Bipar / nº da O.S."
            value={bipado}
            onChange={(e) => setBipado(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleBipar();
              }
            }}
            inputRef={biparRef}
            inputProps={{
              inputMode: "numeric",
              enterKeyHint: "search",
              autoComplete: "off",
              "aria-label": "Bipar código de barras ou digitar o número da O.S.",
            }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <ViewWeekOutlinedIcon fontSize="small" color="disabled" />
                </InputAdornment>
              ),
            }}
          />
          <TextField
            variant="outlined"
            size="small"
            style={{ minWidth: 260 }}
            placeholder="Buscar: nº, cliente, marca, modelo, série..."
            type="search"
            value={searchParam}
            onChange={(e) => setSearchParam(e.target.value)}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" color="disabled" />
                </InputAdornment>
              ),
            }}
          />
          {/* O filtro por situação não faz sentido no quadro: escolher um
              status deixaria as outras seis colunas vazias sem explicação. */}
          {visao === "lista" && (
            <TextField
              select
              variant="outlined"
              size="small"
              label="Situação"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className={`${classes.filter} ${esconder}`}
            >
              <MenuItem value="">Todas</MenuItem>
              {opcoesDeSituacao(situacoes).map((op) => (
                <MenuItem
                  key={op.value}
                  value={op.value}
                  style={op.situacao ? { paddingLeft: 32 } : undefined}
                >
                  {op.label}
                </MenuItem>
              ))}
            </TextField>
          )}
          <TextField
            select
            variant="outlined"
            size="small"
            label="Tipo"
            value={tipoFiltro}
            onChange={(e) => setTipoFiltro(e.target.value)}
            className={`${classes.filter} ${esconder}`}
          >
            <MenuItem value="">Todos</MenuItem>
            <MenuItem value="assistencia">Assistência técnica</MenuItem>
            <MenuItem value="pelicula">Película</MenuItem>
          </TextField>
          <TextField
            select
            variant="outlined"
            size="small"
            label="Técnico"
            value={tecnicoFiltro}
            onChange={(e) => setTecnicoFiltro(e.target.value)}
            className={`${classes.filter} ${esconder}`}
          >
            <MenuItem value="">Todos</MenuItem>
            <MenuItem value="nenhum">Sem técnico</MenuItem>
            {tecnicos.map((t) => (
              <MenuItem key={t.id} value={String(t.id)}>
                {t.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            variant="outlined"
            size="small"
            label="Prazo"
            value={prazoFiltro}
            onChange={(e) => setPrazoFiltro(e.target.value)}
            className={`${classes.filter} ${esconder}`}
          >
            <MenuItem value="">Qualquer</MenuItem>
            <MenuItem value="vencido">Vencido</MenuItem>
            <MenuItem value="hoje">Vence hoje</MenuItem>
            <MenuItem value="amanha">Vence amanhã</MenuItem>
            <MenuItem value="semana">Próximos 7 dias</MenuItem>
            <MenuItem value="sem_prazo">Sem previsão</MenuItem>
          </TextField>
          <Chip
            className={esconder}
            label="Aguardando peça"
            clickable
            variant={aguardandoPeca ? "default" : "outlined"}
            color={aguardandoPeca ? "primary" : "default"}
            onClick={() => setAguardandoPeca((v) => !v)}
          />

          <ToggleButtonGroup
            className={esconder}
            size="small"
            exclusive
            value={visao}
            onChange={(e, valor) => valor && setVisao(valor)}
            aria-label="Como exibir as ordens de serviço"
          >
            <ToggleButton value="lista" aria-label="Ver em lista">
              <Tooltip title="Lista">
                <ViewListOutlinedIcon fontSize="small" />
              </Tooltip>
            </ToggleButton>
            <ToggleButton value="quadro" aria-label="Ver em quadro por situação">
              <Tooltip title="Quadro por situação">
                <ViewColumnOutlinedIcon fontSize="small" />
              </Tooltip>
            </ToggleButton>
          </ToggleButtonGroup>
          {/*
            As configurações da O.S. (avisos, Modo TV, aparência do PDF, termos,
            consulta pelo agente) valem para a empresa toda e só o admin grava.
            Ficam num menu só: cinco botões lado a lado empurravam o "Nova O.S."
            para fora da tela no desktop.
          */}
          {user.profile === "admin" && (
            <>
              <Button
                className={esconder}
                variant="outlined"
                color="primary"
                startIcon={<SettingsOutlinedIcon />}
                endIcon={<ArrowDropDownIcon />}
                aria-haspopup="true"
                aria-controls="menu-config-os"
                onClick={(e) => setMenuConfig(e.currentTarget)}
              >
                Configurar
              </Button>
              <Menu
                id="menu-config-os"
                anchorEl={menuConfig}
                keepMounted
                open={Boolean(menuConfig)}
                onClose={() => setMenuConfig(null)}
                getContentAnchorEl={null}
                anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
                transformOrigin={{ vertical: "top", horizontal: "right" }}
              >
                {[
                  [NotificationsActiveIcon, "Avisos ao cliente", "Mensagens automáticas por situação e o template fora da janela de 24h", setNotificationsOpen],
                  [LabelOutlinedIcon, "Situações", "Crie situações próprias, como Aguardando peça ou Na bancada", setSituacoesOpen],
                  [TvOutlinedIcon, "Modo TV", "Painel das O.S. em andamento para a TV da bancada", setTvOpen],
                  [ImageOutlinedIcon, "Personalizar O.S.", "Logo, cor, fachada, responsável e texto de apresentação", setLogoOpen],
                  [DescriptionOutlinedIcon, "Termos de garantia", "Texto impresso no PDF da O.S.", setTermsOpen],
                  [LinkOutlinedIcon, "Consulta pelo agente", "Onde o agente de IA procura a O.S.: CRM ou InforOS", setInforosOpen],
                ].map(([Icone, titulo, descricao, abrir]) => (
                  <MenuItem
                    key={titulo}
                    onClick={() => {
                      setMenuConfig(null);
                      abrir(true);
                    }}
                    style={{ whiteSpace: "normal", maxWidth: 360 }}
                  >
                    <ListItemIcon style={{ minWidth: 36 }}>
                      <Icone fontSize="small" color="primary" />
                    </ListItemIcon>
                    <ListItemText primary={titulo} secondary={descricao} />
                  </MenuItem>
                ))}
              </Menu>
            </>
          )}
          <Tooltip title={filtrosAbertos ? "Recolher filtros" : "Mostrar filtros"}>
            <Button
              className={classes.botaoFiltros}
              variant={filtrosAbertos ? "contained" : "outlined"}
              color="primary"
              aria-expanded={filtrosAbertos}
              aria-label={
                filtrosAbertos
                  ? "Recolher filtros"
                  : `Mostrar filtros${filtrosAtivos ? ` (${filtrosAtivos} ativos)` : ""}`
              }
              onClick={() => setFiltrosAbertos((v) => !v)}
            >
              <Badge badgeContent={filtrosAtivos} color="secondary" overlap="rectangular">
                <FilterListIcon fontSize="small" />
              </Badge>
            </Button>
          </Tooltip>
          <Button
            variant="contained"
            color="primary"
            endIcon={<ArrowDropDownIcon />}
            aria-haspopup="true"
            aria-controls="menu-nova-os"
            onClick={(e) => setMenuNova(e.currentTarget)}
          >
            Nova O.S.
          </Button>
          <Menu
            id="menu-nova-os"
            anchorEl={menuNova}
            keepMounted
            open={Boolean(menuNova)}
            onClose={() => setMenuNova(null)}
            getContentAnchorEl={null}
            anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
            transformOrigin={{ vertical: "top", horizontal: "right" }}
          >
            <MenuItem
              onClick={() => {
                setMenuNova(null);
                handleOpenModal(null, "assistencia");
              }}
            >
              <ListItemText
                primary="Assistência técnica"
                secondary="Conserto, com checklist e laudo"
              />
            </MenuItem>
            <MenuItem
              onClick={() => {
                setMenuNova(null);
                handleOpenModal(null, "pelicula");
              }}
            >
              <ListItemText
                primary="Película"
                secondary="Só aplicação de película"
              />
            </MenuItem>
          </Menu>
        </MainHeaderButtonsWrapper>
      </MainHeader>

      {visao === "quadro" && (
        <div className={classes.quadroPaper}>
          <ServiceOrderBoard
            searchParam={searchParam}
            aguardandoPeca={aguardandoPeca}
            tipo={tipoFiltro}
            tecnicoId={tecnicoFiltro}
            prazo={prazoFiltro}
            onOpenOrder={(id) => handleOpenModal(id)}
            recarregarRef={recarregarQuadro}
          />
        </div>
      )}

      {visao === "lista" && (
      <Paper
        className={classes.mainPaper}
        variant="outlined"
        onScroll={handleScroll}
      >
        {compacto ? (
          <>
            <ServiceOrderCards
              orders={orders}
              prazoDaOs={prazoDaOs}
              onOpen={handleOpenModal}
              onPdf={handlePdf}
              onEtiqueta={setEtiquetaOrder}
              onSend={handleSend}
              onDelete={
                user.profile === "admin"
                  ? (order) => {
                      setDeletingOrder(order);
                      setConfirmOpen(true);
                    }
                  : undefined
              }
            />
            {loading && (
              <div style={{ display: "flex", justifyContent: "center", padding: 16 }}>
                <CircularProgress size={24} />
              </div>
            )}
            {!loading && orders.length === 0 && (
              <EmptyState
                icon={searchParam || statusFilter ? <SearchOutlinedIcon /> : <DescriptionOutlinedIcon />}
                title={
                  searchParam || statusFilter
                    ? "Nenhuma ordem de serviço encontrada"
                    : "Nenhuma ordem de serviço ainda"
                }
                description={
                  searchParam || statusFilter
                    ? "Ajuste a busca ou troque a situação para “Todas”."
                    : "Abra uma O.S. por aqui ou direto do atendimento, pelo menu do ticket."
                }
              />
            )}
          </>
        ) : (
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell align="center">Nº</TableCell>
              <TableCell>Cliente</TableCell>
              <TableCell>Equipamento</TableCell>
              <TableCell align="center">Situação</TableCell>
              <TableCell align="right">Valor</TableCell>
              <TableCell align="center">Aberta em</TableCell>
              <TableCell>Aberta por</TableCell>
              <TableCell align="center">Ações</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {orders.map((order) => (
              <TableRow key={order.id} hover>
                <TableCell align="center">
                  {formatOrderNumber(order.number)}
                </TableCell>
                <TableCell>
                  {order.customerName}
                  {order.customerPhone && (
                    <div style={{ fontSize: 11, color: "#888" }}>
                      {order.customerPhone}
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  {[order.equipmentType, order.brand, order.model, order.color]
                    .filter(Boolean)
                    .join(" · ") || "-"}
                  {(order.kind === "pelicula" || order.filmApplied) && (
                    <Chip
                      size="small"
                      label={
                        order.kind === "pelicula"
                          ? `Película${order.filmType ? `: ${order.filmType}` : ""}`
                          : "Película aplicada"
                      }
                      style={{
                        display: "block",
                        marginTop: 4,
                        width: "fit-content",
                        background: "#D6E8FF",
                        color: "#0B3D91",
                        fontWeight: 700,
                      }}
                    />
                  )}
                  {order.urgent && (
                    <Chip
                      size="small"
                      label="Urgente"
                      style={{
                        display: "block",
                        marginTop: 4,
                        width: "fit-content",
                        background: "#FFD6D6",
                        color: "#9A0A0A",
                        fontWeight: 700,
                      }}
                    />
                  )}
                  {order.needsPart && (
                    <Chip
                      size="small"
                      label={
                        order.partDescription
                          ? `Aguardando peça: ${order.partDescription}`
                          : "Aguardando peça"
                      }
                      style={{
                        display: "block",
                        marginTop: 4,
                        width: "fit-content",
                        background: "#FFE9C7",
                        color: "#8A4B00",
                        fontWeight: 700,
                      }}
                    />
                  )}
                </TableCell>
                <TableCell align="center">
                  <Chip
                    size="small"
                    label={rotuloDaOs(order)}
                    style={{
                      backgroundColor: corDaOs(order),
                      color: "#fff",
                    }}
                  />
                  {(() => {
                    const p = prazoDaOs(order);
                    if (!p) return null;
                    return (
                      <div style={{ fontSize: 11, marginTop: 4, fontWeight: p.cor ? 700 : 400, color: p.cor }}>
                        {p.texto}
                      </div>
                    );
                  })()}
                  {order.abandonadoEm && !order.retiradoEm && (
                    <div style={{ fontSize: 11, marginTop: 4, fontWeight: 700, color: "#B91C1C" }}>
                      abandonada (não retirada)
                    </div>
                  )}
                  {order.technician?.name && (
                    <div style={{ fontSize: 11, marginTop: 2 }}>
                      Técnico: {order.technician.name}
                    </div>
                  )}
                  {/* Quanto falta da garantia, só depois de concluída. */}
                  {(() => {
                    const g = garantiaRestante(order.closedAt, order.warrantyDays);
                    if (!g || g.pendente) return null;
                    return (
                      <div style={{ fontSize: 11, marginTop: 4, color: g.dias < 0 ? "#B91C1C" : undefined }}>
                        {g.dias < 0
                          ? `garantia vencida há ${-g.dias}d`
                          : g.dias === 0
                          ? "garantia vence hoje"
                          : `garantia: ${g.dias}d`}
                      </div>
                    );
                  })()}
                </TableCell>
                <TableCell align="right">
                  {formatMoney(order.totalValue)}
                </TableCell>
                <TableCell align="center">
                  {order.createdAt
                    ? new Date(order.createdAt).toLocaleDateString("pt-BR")
                    : "-"}
                </TableCell>
                <TableCell>{quemAbriuAOs(order) || "-"}</TableCell>
                <TableCell align="center">
                  <Tooltip title="Editar">
                    <IconButton aria-label="Editar ordem de serviço"
                      size="small"
                      onClick={() => handleOpenModal(order.id)}
                    >
                      <EditIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title="Gerar PDF">
                    <IconButton aria-label="Gerar PDF" size="small" onClick={() => handlePdf(order)}>
                      <PictureAsPdfIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title="Imprimir etiqueta">
                    <IconButton
                      aria-label="Imprimir etiqueta da O.S."
                      size="small"
                      onClick={() => setEtiquetaOrder(order)}
                    >
                      <PrintOutlinedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  <Tooltip title="Enviar ao cliente">
                    <IconButton aria-label="Enviar ao cliente" size="small" onClick={() => handleSend(order)}>
                      <SendIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  {user.profile === "admin" && (
                    <Tooltip title="Excluir">
                      <IconButton aria-label="Excluir ordem de serviço"
                        size="small"
                        onClick={() => {
                          setDeletingOrder(order);
                          setConfirmOpen(true);
                        }}
                      >
                        <DeleteOutlineIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {loading && <TableRowSkeleton columns={8} />}
            {!loading && orders.length === 0 && (
              <EmptyState
                colSpan={8}
                icon={searchParam || statusFilter ? <SearchOutlinedIcon /> : <DescriptionOutlinedIcon />}
                title={
                  searchParam || statusFilter
                    ? "Nenhuma ordem de serviço encontrada"
                    : "Nenhuma ordem de serviço ainda"
                }
                description={
                  searchParam || statusFilter
                    ? "Ajuste a busca ou troque a situação para “Todas”."
                    : "Abra uma O.S. por aqui ou direto do atendimento, pelo menu do ticket."
                }
                action={
                  !searchParam &&
                  !statusFilter && (
                    <Button
                      variant="contained"
                      color="primary"
                      onClick={() => handleOpenModal(null)}
                    >
                      Nova O.S.
                    </Button>
                  )
                }
              />
            )}
          </TableBody>
        </Table>
        )}
      </Paper>
      )}
    </MainContainer>
  );
};

export default ServiceOrders;
