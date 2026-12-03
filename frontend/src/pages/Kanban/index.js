import LigarAgoraButton from "../../components/LigarAgoraButton";
import { lerQuadroGuardado, guardarQuadro } from "../../helpers/quadroGuardado";
import React, {
  useState,
  useEffect,
  useContext,
  useRef,
  useMemo,
  useCallback,
  createContext,
} from "react";
import Checkbox from "@material-ui/core/Checkbox";
import Typography from "@material-ui/core/Typography";
import CheckBoxOutlinedIcon from "@material-ui/icons/CheckBoxOutlined";
import ConfirmationModal from "../../components/ConfirmationModal";
import { makeStyles, useTheme } from "@material-ui/core/styles";
import { green } from "@material-ui/core/colors";
import Tag from "../../components/Tag";
import api from "../../services/api";
import { AuthContext } from "../../context/Auth/AuthContext";
import { SocketContext } from "../../context/Socket/SocketContext";
import Board from "react-trello";
import {
  useEstiloDoQuadro,
  tomDoQuadro,
  useAlturaDaColuna,
  botoesDoCard,
} from "../../components/QuadroKanban/estilo";
import OfflineBoltOutlinedIcon from "@material-ui/icons/OfflineBoltOutlined";
import AutomationRunsDrawer from "../../components/AutomationRunsDrawer";
import { toast } from "react-toastify";
import PhoneOutlinedIcon from "@material-ui/icons/PhoneOutlined";
import NotesOutlinedIcon from "@material-ui/icons/NotesOutlined";
import AssignmentTurnedInOutlinedIcon from "@material-ui/icons/AssignmentTurnedInOutlined";
import HowToRegOutlinedIcon from "@material-ui/icons/HowToRegOutlined";
import { i18n } from "../../translate/i18n";
import { useHistory, useLocation } from "react-router-dom";
import ReportProblemOutlinedIcon from "@material-ui/icons/ReportProblemOutlined";

import Button from "@material-ui/core/Button";
import Dialog from "@material-ui/core/Dialog";
import DialogTitle from "@material-ui/core/DialogTitle";
import DialogContent from "@material-ui/core/DialogContent";
import DialogActions from "@material-ui/core/DialogActions";
import TextField from "@material-ui/core/TextField";
import FormControl from "@material-ui/core/FormControl";
import InputLabel from "@material-ui/core/InputLabel";
import Select from "@material-ui/core/Select";
import MenuItem from "@material-ui/core/MenuItem";
import Menu from "@material-ui/core/Menu";
import Chip from "@material-ui/core/Chip";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import FormControlLabel from "@material-ui/core/FormControlLabel";
import TipoDoValorSelect from "../../components/TipoDoValorSelect";
import useTipoDoValor from "../../hooks/useTipoDoValor";
import Switch from "@material-ui/core/Switch";
import ViewColumnOutlinedIcon from "@material-ui/icons/ViewColumnOutlined";
import PersonAddOutlinedIcon from "@material-ui/icons/PersonAddOutlined";
import TuneOutlinedIcon from "@material-ui/icons/TuneOutlined";
import FilterListOutlinedIcon from "@material-ui/icons/FilterListOutlined";
import Popover from "@material-ui/core/Popover";
import Autocomplete from "@material-ui/lab/Autocomplete";
import tagTones from "../../helpers/tagTones";
import Badge from "@material-ui/core/Badge";
import MoreVertIcon from "@material-ui/icons/MoreVert";
import SearchIcon from "@material-ui/icons/Search";
import InputAdornment from "@material-ui/core/InputAdornment";
import ColumnConfigModal from "../../components/ColumnConfigModal";
import KanbanTemplateModal from "../../components/KanbanTemplateModal";
import PipelinesModal from "../../components/PipelinesModal";
import AccountTreeOutlinedIcon from "@material-ui/icons/AccountTreeOutlined";
import ViewWeekOutlinedIcon from "@material-ui/icons/ViewWeekOutlined";
import CardDetailsModal from "../../components/CardDetailsModal";
import KanbanChatDrawer from "../../components/KanbanChatDrawer";
import SaleChannelDialog from "../../components/SaleChannelDialog";
import EventOutlinedIcon from "@material-ui/icons/EventOutlined";
import PersonOutlineOutlinedIcon from "@material-ui/icons/PersonOutlineOutlined";
import WhatsAppIcon from "@material-ui/icons/WhatsApp";
import UserAvatar from "../../components/UserAvatar";
import AccessTimeOutlinedIcon from "@material-ui/icons/AccessTimeOutlined";
import AnnouncementOutlinedIcon from "@material-ui/icons/AnnouncementOutlined";
import { origemDoCard } from "../../helpers/origemDoLead";
import { SITUACOES, prazoCurto, prazoCompleto } from "../../helpers/tarefas";
import {
  lerContatosCompartilhados,
  resumoDeContatos,
} from "../../helpers/contatoCompartilhado";
import { previaDaLocalizacao } from "../../helpers/localizacaoDaMensagem";
import toastError from "../../errors/toastError";
import ContentLoading from "../../components/ContentLoading";
import { valorEmReais } from "../../helpers/valorEmReais";
import ModoDoValor, { MODO_NOVA, MODO_CORRIGIR } from "../../components/ModoDoValor";

// Campos configuráveis do card do Kanban (config salva na empresa via Settings)
const CARD_FIELDS = [
  { key: "schedule", label: "Agendamentos" },
  { key: "agent", label: "Responsável + fila" },
  { key: "waitTime", label: "Tempo de espera" },
  { key: "ad", label: "Origem do lead" },
  { key: "tags", label: "Tags + canal" },
  { key: "customFields", label: "Campos personalizados" },
  { key: "notes", label: "Última nota" },
  { key: "tasks", label: "Próxima tarefa" },
  { key: "lastMessage", label: "Última mensagem" },
];

const DEFAULT_CARD_FIELDS = {
  schedule: true,
  agent: true,
  waitTime: true,
  // Nasce LIGADO: só 735 atendimentos na base inteira vieram de anúncio, então
  // a linha aparece em pouquíssimos cards — e é justamente neles que ela
  // responde a pergunta que motivou o campo ("de qual anúncio veio este
  // lead?"). Desligado por padrão, ninguém descobriria que existe.
  ad: true,
  tags: true,
  customFields: true,
  // A nota mais recente do atendimento ("liguei, caixa postal"). Nasce
  // LIGADA: é o que o cliente pediu para ver no card, e a linha só existe nos
  // cards que têm nota — o `{...DEFAULT, ...salvo}` faz a chave nova valer
  // mesmo em empresa que já gravou as preferências antes dela existir.
  notes: true,
  // A tarefa pendente mais próxima do prazo ("ligar amanhã 14h"). Nasce
  // LIGADA pelo mesmo motivo da nota: a linha só existe nos cards que têm
  // tarefa, e é neles que ela responde "o que está combinado com este lead?".
  tasks: true,
  lastMessage: false,
};

/*
 * Quantos cards cada coluna monta de uma vez.
 *
 * O `CardSobRolagem` logo abaixo adia o CONTEÚDO do card, mas o react-trello
 * ainda monta um componente de card — com toda a fiação de arrastar-e-soltar do
 * smooth-dnd — para cada ticket que entra na coluna. Medido em 2026-08-18, a
 * IBTECH manda 6.522 cards numa resposta só, 5.502 deles empilhados na coluna
 * padrão: 6.522 componentes montados antes de a tela aparecer.
 *
 * Com a paginação, a coluna nasce com 20 e busca mais ao chegar no fim da
 * rolagem (`onLaneScroll`). Nada é escondido — os tickets já estão todos em
 * memória, a contagem no cabeçalho é a do total e a busca varre a lista
 * inteira. O que muda é QUANDO o nó de DOM é criado.
 *
 * 20 e não 10 porque a coluna precisa nascer com rolagem para o
 * `onLaneScroll` ter o que disparar; e não 50 porque aí a coluna padrão da
 * IBTECH voltaria a montar centenas de cards no primeiro quadro.
 */
const CARDS_POR_PAGINA = 20;

/*
 * Seleção múltipla de cards — mover ou excluir vários de uma vez.
 *
 * A seleção vive num CONTEXTO, e não no estado que monta os cards, por uma
 * razão medida: os cards são construídos por `popularCards`, que faz
 * `setFile` e devolve cada coluna aos 20 primeiros cards. Se marcar uma caixa
 * reconstruísse o quadro, o card nº 35 de uma coluna sumiria no clique — a
 * coluna voltaria ao começo. Com o contexto, só a caixa (e a faixa de ações)
 * redesenha; o quadro fica onde a pessoa rolou.
 */
const SelecaoContext = createContext({
  ativo: false,
  selecionados: new Set(),
  alternar: () => {},
  alternarMuitos: () => {},
});

/**
 * Os cards parados que o lembrete do fim do expediente apontou. Mesma razão da
 * seleção para morar num contexto: ligar e desligar o destaque não pode
 * reconstruir o quadro e devolver as colunas aos 20 primeiros cards.
 *
 * É TEMPORÁRIO: só vale quando a pessoa chega por "Ir para o Kanban" do
 * lembrete (`/kanban?parados=1`), some no "Limpar" ou ao sair da tela, e não
 * é guardado em lugar nenhum.
 */
const ParadosContext = createContext(new Map());

/** O selo "Parado há N dias" no topo do card destacado. */
const SeloDeParado = ({ ticketId }) => {
  const parados = useContext(ParadosContext);
  const p = parados.get(ticketId);
  if (!p) return null;
  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        marginBottom: 6,
        padding: "2px 8px",
        borderRadius: 999,
        backgroundColor: "#FFE0B2",
        color: "#8A3D00",
        fontSize: "0.72rem",
        fontWeight: 700,
      }}
      title={`Está em "${p.coluna}" há ${p.dias} ${p.dias === 1 ? "dia" : "dias"}: mova para a etapa certa ou finalize com o motivo`}
    >
      <ReportProblemOutlinedIcon style={{ fontSize: 13 }} />
      {`Parado há ${p.dias} ${p.dias === 1 ? "dia" : "dias"}`}
    </div>
  );
};

/**
 * O selo do cabeçalho da coluna: quantos cards parados ela tem. Conta pelo id
 * da coluna que o servidor manda (`tagId`), não pelo nome — dois funis podem
 * ter colunas com o mesmo nome. A raia "Em aberto" nunca tem (não é coluna).
 */
const ParadosDaColuna = ({ laneId }) => {
  const parados = useContext(ParadosContext);
  if (!parados.size || laneId === "lane0") return null;
  let total = 0;
  let maisAntigo = 0;
  parados.forEach((p) => {
    if (String(p.tagId) === String(laneId)) {
      total += 1;
      if (p.dias > maisAntigo) maisAntigo = p.dias;
    }
  });
  if (!total) return null;
  return (
    <Tooltip
      title={`${total} card${total === 1 ? "" : "s"} parado${total === 1 ? "" : "s"} nesta coluna, o mais antigo há ${maisAntigo} ${maisAntigo === 1 ? "dia" : "dias"}`}
    >
      <div
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
          marginTop: 4,
          padding: "2px 8px",
          borderRadius: 999,
          backgroundColor: "#FFE0B2",
          color: "#8A3D00",
          fontSize: "0.72rem",
          fontWeight: 700,
        }}
      >
        <ReportProblemOutlinedIcon style={{ fontSize: 13 }} />
        {`${total} parado${total === 1 ? "" : "s"} · até ${maisAntigo} ${maisAntigo === 1 ? "dia" : "dias"}`}
      </div>
    </Tooltip>
  );
};

/**
 * Largura do cabeçalho da coluna. É a do card (o react-trello limita o card a
 * 250px de conteúdo, mais 12px de cada lado): assim a coluna não fica mais
 * larga que os cards por causa do título.
 */
const LARGURA_DO_CABECALHO = 274;

/** A caixa de cada card. Só existe no modo de seleção. */
const CheckDoCard = ({ ticketId }) => {
  const { ativo, selecionados, alternar } = useContext(SelecaoContext);
  if (!ativo) return null;
  return (
    <Checkbox
      size="small"
      color="primary"
      checked={selecionados.has(ticketId)}
      onClick={(e) => {
        e.stopPropagation();
        alternar(ticketId);
      }}
      style={{ padding: 2, marginLeft: -6 }}
      inputProps={{ "aria-label": "Selecionar este card" }}
    />
  );
};

/**
 * "Marcar todos" da coluna. Alcança a coluna INTEIRA — os N que o cabeçalho
 * conta —, não só os 20 montados. Uma caixa que marcasse "todos" e deixasse
 * 300 de fora, em silêncio, é pior do que não ter caixa; o número da coluna
 * está escrito ao lado, e a confirmação repete quantos vão.
 */
const CheckDaColuna = ({ ids }) => {
  const { ativo, selecionados, alternarMuitos } = useContext(SelecaoContext);
  if (!ativo || !ids.length) return null;
  const marcados = ids.filter((id) => selecionados.has(id)).length;
  const todos = marcados === ids.length;
  return (
    <Tooltip title={todos ? "Desmarcar a coluna" : `Marcar os ${ids.length} desta coluna`}>
      <Checkbox
        size="small"
        color="primary"
        checked={todos}
        indeterminate={marcados > 0 && !todos}
        onClick={(e) => {
          e.stopPropagation();
          alternarMuitos(ids, !todos);
        }}
        style={{ padding: 2 }}
        inputProps={{ "aria-label": "Selecionar todos os cards desta coluna" }}
      />
    </Tooltip>
  );
};

/*
 * O último quadro carregado, guardado FORA do componente.
 *
 * Sair do Kanban desmonta a tela e leva o estado junto; ao voltar, ela nascia
 * com `lanes: []` e ficava vazia até as duas requisições voltarem — na IBTECH,
 * o tempo de baixar 6.522 cards. O usuário lia isso como travamento, porque um
 * quadro vazio e um quadro carregando têm exatamente a mesma cara.
 *
 * Guardado num módulo e não em contexto porque é cache, não estado da
 * aplicação: ninguém precisa reagir a ele, e um contexto obrigaria a
 * redesenhar quem estivesse escutando a cada atualização do quadro.
 *
 * **A chave é empresa + usuário, não só empresa.** O que o quadro mostra
 * depende de quem está olhando: o `ListTicketsServiceKanban` filtra por
 * `userId` para quem não é admin (`showAll`). Cacheando só por empresa, um
 * atendente veria por um instante o quadro do colega — e depois ele se
 * corrigiria sozinho, que é o tipo de piscada que ninguém consegue reproduzir
 * para reclamar.
 */
const ultimoQuadro = { chave: null, tags: [], tickets: [] };

/*
 * O FUNIL entra na chave. Sem ele, trocar de funil mostraria por um instante o
 * quadro do funil anterior — colunas de um, cards de outro — e o quadro se
 * corrigiria sozinho meio segundo depois. É a mesma piscada impossível de
 * reproduzir que a chave por usuário já evitava.
 */
/*
 * O PERÍODO também entra na chave. O quadro filtrado é outro quadro: sem ele
 * aqui, voltar à tela mostraria por um instante o recorte da visita anterior —
 * ou, pior, o quadro inteiro por baixo de um filtro ativo.
 */
const chaveDoCache = (user, pipelineId, periodo) =>
  `${user?.companyId ?? localStorage.getItem("companyId")}:${user?.id}:${
    pipelineId || "padrao"
  }:${periodo || "tudo"}`;

/** O funil que a pessoa estava olhando, por empresa e usuário. */
const chaveDoFunilSalvo = (user) =>
  `kanbanPipeline:${user?.companyId ?? localStorage.getItem("companyId")}:${
    user?.id
  }`;

/** O período que a pessoa estava olhando, por empresa e usuário. */
const chaveDoPeriodoSalvo = (user) =>
  `kanbanPeriodo:${user?.companyId ?? localStorage.getItem("companyId")}:${
    user?.id
  }`;

/*
 * Os recortes de período do quadro.
 *
 * Os atalhos são os MESMOS da API dos Relatórios (`ATALHOS` do
 * `periodoDoRelatorio`), e quem os resolve em datas é o servidor: o dia civil
 * que vale é o do Brasil, e o relógio do navegador pode estar em outro fuso.
 * A tela manda o nome do atalho e recebe as datas de volta.
 */
const PERIODOS = [
  { valor: "tudo", rotulo: "Todo o período" },
  { valor: "hoje", rotulo: "Hoje" },
  { valor: "ontem", rotulo: "Ontem" },
  { valor: "7d", rotulo: "Últimos 7 dias" },
  { valor: "14d", rotulo: "Últimos 14 dias" },
  { valor: "30d", rotulo: "Últimos 30 dias" },
  { valor: "90d", rotulo: "Últimos 90 dias" },
  { valor: "mes", rotulo: "Este mês" },
  { valor: "mes-anterior", rotulo: "Mês anterior" },
  // O rótulo fala dos campos LOGO ABAIXO, que estão sempre à vista. Ele não é
  // um "clique aqui para revelar": quem digita uma data já cai neste valor.
  { valor: "personalizado", rotulo: "Datas escolhidas abaixo" },
];

/*
 * `AAAA-MM-DD` em `DD/MM`.
 *
 * Fatiando a string, e nunca por `new Date(dia)`: aquilo é meia-noite UTC, e
 * formatado no fuso do Brasil vira o dia ANTERIOR — a faixa diria "a partir de
 * 31/08" para um recorte que começa em 01/09. É a mesma armadilha que o
 * vencimento da cobrança já obrigou a tratar.
 */
const formatarDia = (dia) => {
  const [ano, mes, d] = String(dia || "").split("-");
  return d ? `${d}/${mes}/${ano.slice(2)}` : dia;
};

/*
 * O filtro de ETIQUETAS fica guardado por empresa, usuário e FUNIL: cada funil
 * tem o seu. Diferente do período, ele é aplicado na tela — o quadro já vem
 * inteiro (não pagina) com as etiquetas de cada card, então filtrar aqui é
 * instantâneo e não custa uma ida ao servidor.
 */
const chaveDasEtiquetasSalvas = (user, pipelineId) =>
  `kanbanEtiquetas:${user?.companyId ?? localStorage.getItem("companyId")}:${
    user?.id
  }:${pipelineId || "padrao"}`;

/** Lê as etiquetas guardadas para o funil. Formato: ids separados por vírgula. */
const etiquetasSalvas = (user, pipelineId) => {
  try {
    const bruto = localStorage.getItem(chaveDasEtiquetasSalvas(user, pipelineId)) || "";
    return bruto
      .split(",")
      .map(Number)
      .filter((id) => Number.isInteger(id) && id > 0);
  } catch (e) {
    return [];
  }
};

/** Lê o período guardado. Formato: `atalho` ou `personalizado|de|ate`. */
const periodoSalvo = (user) => {
  try {
    const bruto = localStorage.getItem(chaveDoPeriodoSalvo(user)) || "tudo";
    const [atalho, de = "", ate = ""] = bruto.split("|");
    if (!PERIODOS.some((p) => p.valor === atalho)) return { atalho: "tudo", de: "", ate: "" };
    return { atalho, de, ate };
  } catch (e) {
    return { atalho: "tudo", de: "", ate: "" };
  }
};

/**
 * Monta o conteúdo do card só quando ele chega perto da tela.
 *
 * O `react-trello` cria um card por ticket, e o conteúdo de cada um é uma
 * árvore JSX com número, valor, etiquetas, atendente e dois botões. Numa coluna
 * com centenas de cards, montar tudo de uma vez é trabalho jogado fora: o
 * usuário vê meia dúzia.
 *
 * `render` é uma FUNÇÃO, não JSX pronto — se fosse JSX, os elementos já teriam
 * sido criados antes de chegar aqui e o adiamento não existiria.
 *
 * Depois de aparecer uma vez, **não desmonta**: sair e voltar rolando faria o
 * card piscar, e o trabalho de montar já foi pago.
 *
 * O `rootMargin` de 300px faz o card se montar antes de entrar no campo de
 * visão, então na rolagem normal ninguém vê o espaço reservado.
 *
 * Isto é diferente do `content-visibility: auto` que já está no CSS: aquele
 * poupa layout e pintura de quem está fora da tela, mas o React já montou tudo.
 */
const CardSobRolagem = ({ render, alturaEstimada = 150 }) => {
  const marcador = useRef(null);
  const [visivel, setVisivel] = useState(false);

  useEffect(() => {
    if (visivel) return undefined;

    const el = marcador.current;
    if (!el) return undefined;

    // Navegador sem IntersectionObserver mostra tudo, como antes.
    if (typeof IntersectionObserver === "undefined") {
      setVisivel(true);
      return undefined;
    }

    const observador = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((e) => e.isIntersecting)) setVisivel(true);
      },
      { rootMargin: "300px 0px" }
    );
    observador.observe(el);
    return () => observador.disconnect();
  }, [visivel]);

  if (visivel) return render();

  return <div ref={marcador} style={{ minHeight: alturaEstimada }} />;
};

const CHANNEL_LABEL = {
  iasolution: "iaSolution",
  official: "Oficial",
  baileys: "WhatsApp",
  hub: "Hub",
  instagram: "Instagram",
  uazapi: "uazapi",
};

// "há 3d", "há 2h", "há 15min", "agora"
const timeAgo = (dateStr) => {
  if (!dateStr) return "";
  const diff = Date.now() - new Date(dateStr).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "agora";
  if (min < 60) return `há ${min}min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h}h`;
  const d = Math.floor(h / 24);
  return `há ${d}d`;
};

const formatBRL = (v) => {
  const n = Number(v) || 0;
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
};

const formatSchedule = (sendAt) => {
  if (!sendAt) return "";
  const d = new Date(sendAt);
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const useStyles = makeStyles((theme) => ({
  // O react-trello estiliza com styled-components, que injeta DEPOIS do JSS.
  // Com a mesma especificidade (uma classe), quem entra depois vence — por
  // isso as regras de layout aqui precisam de `!important`. Só cor e borda,
  // que a biblioteca não define, passam sem ele.
  container: {
    display: "flex",
    flexDirection: "column",
    height: "calc(100vh - 48px)",
  },
  toolbar: {
    display: "flex",
    alignItems: "center",
    // Com o seletor de período a barra passou a caber justo em 1080p; sem o
    // wrap, o campo de busca é espremido até não dar para ler o que se digita.
    flexWrap: "wrap",
    gap: 10,
    padding: theme.spacing(1.5, 2),
    borderBottom: theme.palette.type === "light" ? "1px solid #E5E2DA" : "1px solid #333",
    backgroundColor: theme.palette.type === "light" ? "#FFFFFF" : theme.palette.tabHeaderBackground,
    // No celular a barra quebrava em seis linhas e empurrava o quadro para a
    // metade de baixo da tela. Os campos dividem a largura (o `minWidth` de
    // 230/260px vem inline, daí o `!important`), a busca vai para o fim
    // ocupando a linha toda, e os botões viram uma fileira que rola de lado.
    [theme.breakpoints.down("xs")]: {
      gap: 8,
      padding: theme.spacing(1),
      "& > .MuiTextField-root": {
        flex: "1 1 140px",
        minWidth: "0 !important",
      },
      "& > $buscaDoQuadro": {
        flex: "1 1 100%",
        order: 10,
      },
      "& > $espacador": { display: "none" },
    },
  },
  buscaDoQuadro: {},
  espacador: { flex: 1 },
  // Os botões são filhos diretos da barra no computador (`display: contents`
  // não cria caixa nenhuma); no celular viram uma fileira própria.
  acoesDaBarra: {
    display: "contents",
    [theme.breakpoints.down("xs")]: {
      display: "flex",
      flex: "1 1 100%",
      gap: 8,
      overflowX: "auto",
      paddingBottom: 2,
      "& .MuiButton-root": {
        flex: "none",
        whiteSpace: "nowrap",
        padding: "5px 12px",
      },
    },
  },
  painelDeFiltros: {
    // Largura de um painel de filtros, não da tela: com `fullWidth` nos campos
    // e sem isto, o Popover encolhe até o texto do seletor.
    width: 320,
    maxWidth: "90vw",
    padding: theme.spacing(2),
    display: "flex",
    flexDirection: "column",
    gap: 4,
  },
  tituloDoFiltro: {
    fontSize: "0.72rem",
    fontWeight: 700,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: theme.palette.tintaSuave,
    marginBottom: theme.spacing(0.5),
  },
  acoesDoFiltro: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    marginTop: theme.spacing(1.5),
  },
  // A faixa do recorte de período. Mesma linguagem da faixa de seleção —
  // tingida para dizer "há um filtro ligado", e não mais uma linha branca.
  faixaDePeriodo: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 10,
    padding: theme.spacing(1, 2),
    borderBottom: `1px solid ${theme.palette.borda}`,
    backgroundColor:
      theme.palette.type === "light"
        ? "rgba(104,46,227,0.07)"
        : "rgba(167,139,250,0.10)",
    fontSize: "0.85rem",
  },
  // A tarja de filtro ativo: âmbar e com borda à esquerda, para não ser
  // confundida com as faixas roxas (seleção, cards parados). As cores são
  // fixas nos dois modos porque o fundo é sempre o mesmo âmbar claro/escuro.
  tarjaDeFiltro: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    padding: theme.spacing(1, 2),
    borderBottom: `1px solid ${theme.palette.borda}`,
    borderLeft: "4px solid #D97706",
    backgroundColor: theme.palette.type === "light" ? "#FEF3C7" : "rgba(217,119,6,0.18)",
    color: theme.palette.type === "light" ? "#78350F" : "#FCD34D",
    fontSize: "0.85rem",
  },
  tarjaIcone: { color: "inherit" },
  tarjaTitulo: {
    fontWeight: 800,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  tarjaTexto: { fontWeight: 500 },
  tarjaFicha: {
    backgroundColor: theme.palette.type === "light" ? "#FFFFFF" : "rgba(0,0,0,0.25)",
    color: "inherit",
    border: "1px solid rgba(217,119,6,0.45)",
    maxWidth: 360,
  },
  tarjaBotao: {
    color: "inherit",
    borderColor: "currentColor",
    fontWeight: 700,
  },
  // A faixa da seleção múltipla: tingida da primária para dizer "você está
  // num modo", e não mais uma linha branca igual à de cima.
  faixaDeSelecao: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 10,
    padding: theme.spacing(1, 2),
    borderBottom: `1px solid ${theme.palette.borda}`,
    backgroundColor: theme.palette.type === "light" ? "rgba(104,46,227,0.07)" : "rgba(167,139,250,0.10)",
    fontSize: "0.85rem",
  },
  boardWrap: {
    flex: 1,
    // Mesmo motivo do `minHeight: 0` lá dentro: um filho flex não encolhe
    // abaixo do próprio conteúdo sem isto, e a altura da coluna vaza.
    minHeight: 0,
    overflow: "hidden",
    padding: theme.spacing(1),
  },
  // button, buttonSecundario e buttonIcone: ver botoesDoCard.
  ...botoesDoCard(theme),
  colorField: {
    width: 64,
    minWidth: 64,
    padding: 0,
  },

  /*
   * "O cliente falou por último e ninguém respondeu".
   *
   * É um PONTO e não uma pílula com número, porque o que se sabe é um sim ou
   * não — desenhar um "1" prometeria uma contagem que não existe (ver o
   * comentário no card).
   *
   * O verde é o MESMO da lista de atendimentos (green[600]): é assim que "tem
   * cliente esperando" se lê no resto do sistema, e uma segunda cor faria o
   * quadro e a fila parecerem falar de coisas diferentes.
   *
   * O anel usa a cor do CARD, não branco: no modo escuro um anel branco
   * deixaria um pingo claro em volta do ponto. Ele existe para o verde não
   * encostar no texto quando o número for longo.
   */
  semResposta: {
    marginLeft: "auto",
    flexShrink: 0,
    width: 10,
    height: 10,
    borderRadius: "50%",
    backgroundColor: green[600],
    boxShadow: `0 0 0 2px ${theme.palette.superficie}`,
  },
}));

const Kanban = () => {
  const classes = useStyles();
  useEstiloDoQuadro();
  const theme = useTheme();
  // Os cartões do react-trello são montados como JSX solto, fora do makeStyles,
  // então precisam das cores em mão. Antes eram #666/#888/#EEE fixos, que não
  // acompanhavam o modo escuro.
  const escuro = theme.palette.type === "dark";
  const tom = tomDoQuadro(theme);
  // A altura da coluna vem MEDIDA, em pixels (ver useAlturaDaColuna).
  const [boardWrapRef, alturaColuna] = useAlturaDaColuna();

  const history = useHistory();
  const location = useLocation();

  /*
   * O destaque dos cards parados (lembrete do fim do expediente). Ligado pelo
   * `?parados=1` da URL; a lista vem do servidor com a MESMA régua do popup.
   */
  const destacarParados =
    new URLSearchParams(location.search).get("parados") === "1";
  const [parados, setParados] = useState(() => new Map());
  const [paradosInfo, setParadosInfo] = useState(null);
  useEffect(() => {
    if (!destacarParados) {
      setParados(new Map());
      setParadosInfo(null);
      return;
    }
    let vivo = true;
    api
      .get("/kanban-reminder/stale")
      .then(({ data }) => {
        if (!vivo) return;
        setParados(
          new Map((data.cards || []).map((c) => [Number(c.ticketId), c]))
        );
        setParadosInfo({ limiarDias: data.limiarDias, truncado: data.truncado });
      })
      .catch((err) => {
        if (vivo) toastError(err);
      });
    return () => {
      vivo = false;
    };
  }, [destacarParados]);
  const limparParados = () => history.replace("/kanban");

  // Precisa vir ANTES do estado: e o usuario que decide se o cache da ultima
  // visita serve para esta.
  const { user } = useContext(AuthContext);

  /*
   * Nasce com o que ficou da última visita, quando é do mesmo usuário. Não é
   * "mostrar dado velho": o quadro é refeito em segundo plano logo em seguida
   * e se corrige sozinho — o que se ganha é a tela não passar por um estado
   * vazio que parece defeito.
   */
  /*
   * Qual funil o quadro está mostrando.
   *
   * Lido do `localStorage` já no estado inicial, e não num efeito: o cache do
   * quadro é indexado por funil, e descobrir o funil um render depois faria a
   * tela abrir no quadro errado e trocar sozinha na frente de quem olha.
   */
  const [pipelines, setPipelines] = useState([]);
  const [pipelineId, setPipelineId] = useState(() => {
    const salvo = Number(localStorage.getItem(chaveDoFunilSalvo(user)));
    return salvo > 0 ? salvo : null;
  });
  const [pipelinesOpen, setPipelinesOpen] = useState(false);

  /*
   * O PERÍODO do quadro — "puxar só os leads de um intervalo".
   *
   * Fica no navegador, como a escolha do funil e a da ordem: é preferência de
   * quem olha. **E por isso a faixa tingida logo abaixo da barra existe** —
   * filtro que esconde card e não se anuncia vira "meus leads sumiram", e o
   * chamado chega dias depois de alguém ter escolhido o recorte.
   *
   * Lido já no estado inicial, e não num efeito: o cache do quadro é indexado
   * pelo período, e descobri-lo um render depois faria a tela abrir no recorte
   * errado e trocar sozinha na frente de quem olha.
   */
  const [periodo, setPeriodo] = useState(() => periodoSalvo(user));
  /*
   * Qual data o recorte corta: a ENTRADA do lead (`createdAt`, a régua dos
   * Relatórios) ou a última movimentação (`updatedAt`).
   *
   * As duas existem porque aqui o atendimento é um por contato por conexão e
   * **REABRE** em vez de nascer de novo: o `createdAt` é a data da primeira
   * conversa com aquela pessoa, não a da vez em que ela voltou. "Leads que
   * entraram em setembro" e "o que se moveu em setembro" são perguntas
   * diferentes, e o cliente faz as duas.
   */
  const [campoDeData, setCampoDeData] = useState(
    () => localStorage.getItem("kanbanCampoDeData") || "criacao"
  );
  /** O período que o SERVIDOR resolveu — é ele que a faixa escreve. */
  const [periodoNoAr, setPeriodoNoAr] = useState(null);
  /*
   * O painel de filtros, e o RASCUNHO dentro dele.
   *
   * O painel trabalha numa cópia: mexer no seletor não refaz o quadro, só o
   * "Aplicar" refaz. Sem isso, escolher o período personalizado e depois cada
   * uma das duas datas dispararia três consultas — duas delas de um recorte
   * que ninguém pediu ("de 01/09 até nada").
   */
  const [filtrosAnchor, setFiltrosAnchor] = useState(null);
  const [rascunho, setRascunho] = useState({
    atalho: "tudo",
    de: "",
    ate: "",
    campoDeData: "criacao"
  });

  /*
   * A chave do recorte, para o cache e para as dependências dos efeitos. Um
   * período personalizado pela metade (só uma data escolhida no calendário)
   * conta como as datas que já existem — é o que permite "de 01/09 até hoje".
   */
  const chaveDoPeriodo =
    periodo.atalho === "personalizado"
      ? `personalizado|${periodo.de}|${periodo.ate}|${campoDeData}`
      : `${periodo.atalho}|${campoDeData}`;

  const cacheServe =
    ultimoQuadro.chave === chaveDoCache(user, pipelineId, chaveDoPeriodo);
  // Para a cópia do navegador não pintar por cima de uma resposta do servidor
  // que já chegou, nem do quadro de outro funil/período escolhido no meio.
  const respondeuRef = useRef(null);
  const chaveAtualRef = useRef(null);
  chaveAtualRef.current = chaveDoCache(user, pipelineId, chaveDoPeriodo);
  const [tags, setTags] = useState(cacheServe ? ultimoQuadro.tags : []);
  const [tickets, setTickets] = useState(cacheServe ? ultimoQuadro.tickets : []);
  /** Só a PRIMEIRA carga mostra espera; a revalidação é silenciosa. */
  const [carregando, setCarregando] = useState(!cacheServe);
  const [search, setSearch] = useState("");
  // A busca digitada e a busca que de fato refaz o quadro são estados
  // SEPARADOS de propósito. `popularCards` reconstrói todas as colunas e o JSX
  // de todos os cards; com `search` direto nas dependências do efeito, cada
  // tecla recriava milhares de elementos React — em um quadro de 6.264 cards
  // isso congelava a digitação. O campo continua respondendo na hora; só o
  // trabalho pesado espera a pessoa parar de digitar.
  const [buscaAplicada, setBuscaAplicada] = useState("");
  /*
   * Filtro por ETIQUETA (2026-10-21): mostra só os cards que têm QUALQUER UMA
   * das escolhidas. Só entram as etiquetas comuns (Venda, Suporte, IA
   * Desligada…) — as que são coluna de algum funil ficam fora, porque filtrar
   * por coluna é o mesmo que olhar a coluna.
   */
  const [etiquetasFiltro, setEtiquetasFiltro] = useState(() =>
    etiquetasSalvas(user, pipelineId)
  );
  const [opcoesDeEtiqueta, setOpcoesDeEtiqueta] = useState(null);
  // Etiqueta apagada (ou que virou coluna) depois de guardada sai do filtro:
  // senão ele esconderia todos os cards sem mostrar por quê.
  const etiquetasAtivas = opcoesDeEtiqueta
    ? etiquetasFiltro.filter((id) => opcoesDeEtiqueta.some((o) => o.id === id))
    : etiquetasFiltro;
  const temEtiquetas = etiquetasAtivas.length > 0;
  const passaNasEtiquetas = (ticket) =>
    !temEtiquetas ||
    (ticket.tags || []).some((t) => etiquetasAtivas.includes(t.id));
  // Busca de lead: nome ou número do contato. Vazio = mostra tudo. Uma régua
  // só, usada pelo quadro e pela tarja de filtro (o número dela tem de bater
  // com o que está na tela).
  const termoDaBusca = buscaAplicada.trim().toLowerCase();
  const passaNaBusca = (t) => {
    if (!termoDaBusca) return true;
    // "(11) 98888-7777" tem de achar 5511988887777.
    const digitos = termoDaBusca.replace(/\D/g, "");
    return (
      (t.nomeDoLead || "").toLowerCase().includes(termoDaBusca) ||
      (t.contact?.name || "").toLowerCase().includes(termoDaBusca) ||
      (t.contact?.number || "").includes(termoDaBusca) ||
      (digitos.length >= 3 && (t.contact?.number || "").includes(digitos))
    );
  };
  const socketManager = useContext(SocketContext);
  const refreshTimer = useRef(null);
  /*
   * O funil e o período de AGORA, para o `fetchTickets` que o socket guardou.
   * Atribuído no corpo do render de propósito: um efeito o atualizaria um
   * render depois, e a primeira recarga disparada pelo socket usaria o valor
   * anterior.
   */
  const consultaRef = useRef({ pipelineId: null, periodo: { atalho: "tudo" }, campoDeData: "criacao" });
  consultaRef.current = { pipelineId, periodo, campoDeData };
  const { profile } = user;
  const jsonString = user.queues.map((queue) => queue.UserQueue.queueId);

  // Dialogs
  const [templateOpen, setTemplateOpen] = useState(false);
  const [columnOpen, setColumnOpen] = useState(false);
  const [columnName, setColumnName] = useState("");
  const [columnColor, setColumnColor] = useState("#682EE3");
  const [savingColumn, setSavingColumn] = useState(false);

  const [cardOpen, setCardOpen] = useState(false);
  const [cardName, setCardName] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [cardTagId, setCardTagId] = useState("");
  const [savingCard, setSavingCard] = useState(false);

  // Config de aparência do card (empresa toda, via Settings)
  const [cardFields, setCardFields] = useState(DEFAULT_CARD_FIELDS);
  const [configOpen, setConfigOpen] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);

  // Coluna que recebe o card quando um valor é lançado ("" = desligado)
  const [closedTagId, setClosedTagId] = useState("");

  // Menu (⋮) e configurações da coluna
  const [colMenuAnchor, setColMenuAnchor] = useState(null);
  const [colMenuLane, setColMenuLane] = useState({ id: null, name: "" });
  /*
   * Ordem dos cards, para o quadro INTEIRO: "" (a do servidor, updatedAt
   * DESC), "recente" ou "antigo" — por última modificação. Fica no navegador,
   * como a escolha do funil: é preferência de quem olha, não dado do quadro.
   * Nasceu por coluna e virou geral no mesmo dia, a pedido.
   */
  const [ordemGeral, setOrdemGeral] = useState(() => {
    try {
      return localStorage.getItem("kanbanOrdem") || "";
    } catch (e) {
      return "";
    }
  });
  const [columnConfigOpen, setColumnConfigOpen] = useState(false);
  const [columnConfigTag, setColumnConfigTag] = useState(null);

  // Detalhes do card (modal ao clicar no card)
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsTicket, setDetailsTicket] = useState(null);

  // Conversa com o lead sem sair do quadro.
  const [chatTicketId, setChatTicketId] = useState(null);

  // "Como a venda foi feita?" — aberto quando o servidor diz que o card
  // acabou de entrar na coluna de fechamento ({ ticketId, nome }).
  const [perguntaDeVenda, setPerguntaDeVenda] = useState(null);

  /*
   * Manda o número do lead para o celular, pelo ntfy.
   *
   * O erro vai para a TELA, e não para o log: quem clicou vai ficar olhando
   * o aparelho esperando a notificação, e um erro engolido faria a pessoa
   * concluir que o celular é que está com problema.
   *
   * NÃO usa estado de carregando: o card é montado às centenas, e um estado
   * por card redesenharia o quadro a cada clique. A chamada é de milissegundos
   * e o toast já diz o que aconteceu.
   */
  /*
   * Botão "Registrar presença" do card em agendamento (02/12/2026). Só
   * registra — não move o card. O quadro se atualiza pelo socket
   * (EmitTicketUpdate no servidor), que traz o `ticket.presenca` novo.
   */
  /*
   * Opções do botão (2026-12-03, `presencaAgendamentoOpcoes`): com opções, o
   * clique abre o popup "Como foi a visita?" e a escolha vai junto. Em REF
   * porque o card é construído uma vez e o onClick fecharia sobre o estado
   * do primeiro render.
   */
  const presencaOpcoesRef = useRef([]);
  const [presencaPopup, setPresencaPopup] = useState(null);
  const [presencaEnviando, setPresencaEnviando] = useState(false);

  const registrarPresenca = async (ticketId, nomeDoContato, opcao) => {
    if (!opcao && presencaOpcoesRef.current.length) {
      setPresencaPopup({ ticketId, nome: nomeDoContato || "" });
      return;
    }
    setPresencaEnviando(true);
    try {
      const { data } = await api.post(`/kanban/tickets/${ticketId}/presence`, opcao ? { opcao } : {});
      toast.success(
        data?.movidoPara
          ? `Presença registrada · ${data.resultado} — card movido para ${data.movidoPara}`
          : data?.resultado
          ? `Presença registrada · ${data.resultado}`
          : "Presença registrada"
      );
      setPresencaPopup(null);
    } catch (err) {
      toastError(err);
    } finally {
      setPresencaEnviando(false);
    }
  };

  const avisarLigacao = async (ticketId) => {
    try {
      const { data } = await api.post(`/tickets/${ticketId}/ntfy`);
      toast.success(`Número enviado para o celular: ${data.numero}`);
    } catch (err) {
      toastError(err);
    }
  };

  // Valor do negócio (por card)
  const [valueOpen, setValueOpen] = useState(false);
  const [valueTicket, setValueTicket] = useState({ id: null, name: "" });
  const [valueInput, setValueInput] = useState("");
  const [savingValue, setSavingValue] = useState(false);
  // Lançar o valor NÃO fecha a venda por padrão: muita loja anota o valor
  // orçado antes de fechar, e só a coluna de fechamento conta como venda.
  const [valueMoverFechamento, setValueMoverFechamento] = useState(false);
  const [valueTinhaValor, setValueTinhaValor] = useState(false);
  // Mensalidade × pagamento único — só onde a empresa ligou (Opções).
  const tipoDoValorLigado = useTipoDoValor();
  const [valueTipo, setValueTipo] = useState("");
  const [valueModo, setValueModo] = useState(MODO_NOVA);
  const [valueTotal, setValueTotal] = useState(0);

  // meta por coluna (total R$ e contagem) para o header
  const laneMetaRef = useRef({});

  /*
   * As automacoes por coluna, para o raio no cabecalho.
   *
   * Vive num REF pelo mesmo motivo do laneMetaRef: o CustomLaneHeader e
   * criado UMA vez (useMemo com []) para o react-trello nao remontar as
   * colunas a cada render. Lendo de um estado, ele fecharia sobre o valor
   * da primeira renderizacao e o contador nunca mudaria.
   */
  const automacoesPorColunaRef = useRef({});
  const abrirExecucoesRef = useRef(() => {});
  const [execucoesDaColuna, setExecucoesDaColuna] = useState(null);

  /*
   * Os tickets de cada coluna, inteiros, e o construtor de card do último
   * `popularCards`. É deles que sai a próxima página quando o usuário rola uma
   * coluna — em `ref` e não em estado porque mudar isto NÃO deve redesenhar o
   * quadro: quem redesenha é o `setFile`, e um estado aqui provocaria um
   * segundo render a cada reconstrução.
   */
  const ticketsPorColuna = useRef({});
  const construirCard = useRef(null);
  /*
   * Quantas páginas de cada coluna já viraram card. Sem isto, toda recarga
   * (e o socket recarrega a cada mensagem nova) devolvia cada coluna aos 20
   * primeiros: quem tinha rolado até o card 60 via a coluna encolher e a
   * rolagem pular para cima — a tela "voltava ao estado anterior" no meio de
   * uma conversa. Guardando as páginas, a reconstrução monta o mesmo tanto.
   */
  const paginasPorColuna = useRef({});

  const handleSaveValue = async () => {
    setSavingValue(true);
    try {
      const { data } = await api.put(`/kanban/tickets/${valueTicket.id}/value`, {
        value: valorEmReais(valueInput),
        moverParaFechamento: valueMoverFechamento,
        novaVenda: valueTinhaValor && valueModo === MODO_NOVA,
        ...(tipoDoValorLigado ? { valueKind: valueTipo || null } : {}),
      });
      setValueOpen(false);
      // O backend move o card para a coluna de fechamento quando o valor é
      // lançado pela primeira vez; sem o aviso, o card "sumiria" da coluna
      // onde o usuário estava olhando, sem explicação.
      if (data?.movedToColumn?.name) {
        toast.success(`Negócio movido para "${data.movedToColumn.name}".`);
      }
      if (data?.pedirCanalDaVenda) {
        setPerguntaDeVenda({ ticketId: valueTicket.id, nome: valueTicket.name });
      }
      await fetchTickets(jsonString);
    } catch (err) {
      toastError(err);
    } finally {
      setSavingValue(false);
    }
  };

  /*
   * A raia "Em aberto" do funil que está na tela. Ela não é etiqueta — é onde
   * fica o card sem coluna —, mas desde 2026-09-15 cada funil pode dar-lhe
   * nome, cor e automações (`Pipelines.defaultLaneName/Color`, e
   * `KanbanAutomations` com `tagId` nulo + `pipelineId`).
   */
  const pipelineAtual =
    pipelines.find((p) => p.id === (pipelineId || pipelines[0]?.id)) || null;
  const raia = {
    pipelineId: pipelineAtual?.id ?? null,
    nome: pipelineAtual?.defaultLaneName || i18n.t("kanban.open"),
    cor: pipelineAtual?.defaultLaneColor || null,
  };
  // O cabeçalho é criado uma vez (useMemo com []); a ref é o que lhe dá o
  // funil de AGORA, para achar as automações da raia certa.
  const raiaRef = useRef(raia);
  raiaRef.current = raia;
  const chaveDaRaia = (pid) => `raia:${pid}`;

  // header customizado da coluna precisa sempre do handler mais recente
  const openColumnMenuRef = useRef(() => {});
  abrirExecucoesRef.current = (lane) =>
    setExecucoesDaColuna(
      lane.id === "lane0"
        ? // "raia" é o que o servidor lê como "execuções com tagId nulo"
          { id: "raia", chave: chaveDaRaia(raiaRef.current.pipelineId), name: lane.title }
        : { id: String(lane.id), name: lane.title }
    );
  openColumnMenuRef.current = (event, lane) => {
    if (!lane) return;
    setColMenuAnchor(event.currentTarget);
    setColMenuLane({ id: lane.id, name: lane.title });
  };

  const findTag = (id) => tags.find((t) => String(t.id) === String(id));

  const handleEditColumn = () => {
    if (colMenuLane.id === "lane0") {
      setColumnConfigTag({
        id: "lane0",
        raia: true,
        pipelineId: raia.pipelineId,
        name: raia.nome,
        color: raia.cor || "#682EE3",
      });
      setColumnConfigOpen(true);
      setColMenuAnchor(null);
      return;
    }
    const tag = findTag(colMenuLane.id);
    if (tag) {
      /*
       * A tag INTEIRA, não três campos escolhidos a dedo.
       *
       * Enquanto foi `{id, name, color}`, qualquer configuração nova da coluna
       * nascia desligada no modal — e o Salvar a gravava desligada, desfazendo
       * o que alguém tinha ligado. É o que aconteceria com
       * `manterAgentePausado`: o admin travaria a coluna, editaria a cor no dia
       * seguinte e destravaria sem tocar no interruptor.
       */
      setColumnConfigTag({ ...tag });
      setColumnConfigOpen(true);
    }
    setColMenuAnchor(null);
  };

  const handleDuplicateColumn = async () => {
    const tag = findTag(colMenuLane.id);
    setColMenuAnchor(null);
    if (!tag) return;
    try {
      await api.post("/tags", {
        name: `${tag.name} (cópia)`,
        color: tag.color || "#682EE3",
        kanban: 1,
        // A cópia fica no funil da ORIGINAL, não no que o seletor mostra:
        // duplicar é criar a irmã ao lado, e sem isto ela nascia no funil
        // padrão da empresa — ou seja, sumia do quadro em que foi duplicada.
        pipelineId: tag.pipelineId ?? pipelineId ?? null,
      });
      toast.success("Coluna duplicada!");
      await fetchTags();
    } catch (err) {
      toast.error("Não foi possível duplicar a coluna.");
    }
  };

  const mudarOrdem = (ordem) => {
    setOrdemGeral(ordem);
    try {
      localStorage.setItem("kanbanOrdem", ordem);
    } catch (e) {}
    // Nova ordem = recomeça do topo; manter a página levaria a pessoa a um
    // trecho da lista que não é o que ela acabou de pedir.
    paginasPorColuna.current = {};
  };

  const handleDownloadPlanilha = async () => {
    const tag = findTag(colMenuLane.id);
    setColMenuAnchor(null);
    if (!tag && colMenuLane.id !== "lane0") return;
    const kanbanTagIds = tags.map((t) => t.id);
    // A planilha sai com o filtro de etiquetas, como sai com o período.
    const doFiltro = tickets.filter(passaNasEtiquetas);
    const rows = tag
      ? doFiltro.filter((t) => (t.tags || []).some((x) => x.id === tag.id))
      : // a raia: quem não está em coluna nenhuma
        doFiltro.filter((t) => !(t.tags || []).some((x) => kanbanTagIds.includes(x.id)));
    if (rows.length === 0) {
      toast.info("Esta coluna não tem cards para exportar.");
      return;
    }

    // Só carrega a biblioteca quando alguém pede a planilha: ela é pesada e
    // o quadro abre sem precisar dela.
    let XLSX;
    try {
      XLSX = await import("xlsx");
    } catch (e) {
      toast.error("Não foi possível gerar a planilha. Recarregue a página e tente de novo.");
      return;
    }

    /*
     * Os campos personalizados INTEIROS: o quadro só carrega os dois
     * primeiros de cada card, cortados, então pedimos ao servidor os de
     * todos os cards da coluna numa ida só. Falhando, a planilha sai sem
     * eles e o aviso diz isso — nunca incompleta calada.
     */
    let camposPorCard = {};
    try {
      const { data: resp } = await api.post("/ticket-custom-fields/lote", {
        ticketIds: rows.map((t) => t.id),
      });
      camposPorCard = resp?.campos || {};
    } catch (e) {
      toast.warning(
        "Não foi possível carregar os campos personalizados. A planilha sai sem eles."
      );
    }
    // Uma coluna por nome de campo, na ordem em que aparecem. Maiúscula e
    // espaço nas pontas não separam colunas ("Modelo" e "modelo " são uma).
    const nomesDosCampos = [];
    const colunaDoCampo = {};
    rows.forEach((t) =>
      (camposPorCard[t.id] || []).forEach((f) => {
        const chave = String(f.name || "").trim().toLowerCase();
        if (!chave || chave in colunaDoCampo) return;
        colunaDoCampo[chave] = nomesDosCampos.length;
        nomesDosCampos.push(String(f.name).trim());
      })
    );
    // O Excel não aceita mais de 32.767 caracteres numa célula.
    const celula = (v) => {
      const txt = String(v ?? "");
      return txt.length > 32000 ? txt.slice(0, 32000) + "…" : txt;
    };

    const nomeDaColuna = tag ? tag.name : colMenuLane.name || "Em aberto";
    const SITUACAO = { open: "Em atendimento", pending: "Aguardando", closed: "Finalizado" };
    // Data de verdade na célula (o Excel ordena e filtra), não texto. Vai
    // como número de série do Excel na hora LOCAL de quem baixa: a gravação
    // por objeto Date do xlsx arredonda para baixo (11:30 vira 11:29).
    const data = (v) => {
      if (!v) return null;
      const d = new Date(v);
      if (Number.isNaN(d.getTime())) return null;
      const local = d.getTime() - d.getTimezoneOffset() * 60000;
      return local / 86400000 + 25569;
    };
    const entradaNaColuna = (t) => {
      if (!tag) return null;
      const x = (t.tags || []).find((y) => y.id === tag.id);
      return data(x?.TicketTag?.createdAt);
    };

    const cabecalho = [
      "Nome",
      "Telefone",
      "E-mail",
      "Coluna",
      "Valor (R$)",
      "Responsável",
      "Etiquetas",
      "Situação",
      "Origem",
      "Entrou na coluna",
      "Criado em",
      "Última movimentação",
      "Última mensagem",
      "Próximo agendamento",
      "Próxima tarefa",
      "Última nota",
      ...nomesDosCampos,
    ];
    const linhas = rows.map((t) => {
      const origem = origemDoCard(t);
      const tarefa = t.tarefas?.proxima;
      const campos = new Array(nomesDosCampos.length).fill("");
      (camposPorCard[t.id] || []).forEach((f) => {
        const i = colunaDoCampo[String(f.name || "").trim().toLowerCase()];
        // Mesmo nome repetido no card: os valores ficam juntos, não um por cima do outro.
        if (i !== undefined) campos[i] = campos[i] ? `${campos[i]} | ${celula(f.value)}` : celula(f.value);
      });
      return [
        t.nomeDoLead || t.contact?.name || "",
        t.contact?.number || "",
        t.contact?.email || "",
        nomeDaColuna,
        // Número, para somar no Excel. Sem valor fica em branco, não zero.
        t.value != null && t.value !== "" && Number(t.value) ? Number(t.value) : null,
        t.user?.name || "",
        (t.tags || [])
          .filter((x) => !kanbanTagIds.includes(x.id))
          .map((x) => x.name)
          .join(", "),
        SITUACAO[t.status] || t.status || "",
        origem ? origem.rotulo : "",
        entradaNaColuna(t),
        data(t.createdAt),
        data(t.updatedAt),
        t.lastMessage || "",
        data(t.nextSchedule?.sendAt),
        tarefa ? tarefa.title : "",
        t.notas?.ultima?.note || "",
        ...campos,
      ];
    });

    const ws = XLSX.utils.aoa_to_sheet([cabecalho, ...linhas]);
    // Formato das colunas de valor e data, e larguras legíveis.
    const COL_VALOR = 4;
    const COLS_DATA = [9, 10, 11, 13];
    for (let r = 1; r <= linhas.length; r++) {
      const v = ws[XLSX.utils.encode_cell({ r, c: COL_VALOR })];
      if (v && v.t === "n") v.z = '"R$" #,##0.00';
      COLS_DATA.forEach((c) => {
        const cel = ws[XLSX.utils.encode_cell({ r, c })];
        if (cel && cel.t === "n") cel.z = "dd/mm/yyyy hh:mm";
      });
    }
    ws["!cols"] = [
      28, 16, 26, 18, 12, 20, 28, 15, 26, 17, 17, 17, 40, 17, 30, 40,
      ...nomesDosCampos.map((n) => Math.min(Math.max(n.length + 2, 18), 40)),
    ].map((wch) => ({ wch }));
    // Cabeçalho fixo e filtro em todas as colunas.
    ws["!autofilter"] = {
      ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: linhas.length, c: cabecalho.length - 1 } }),
    };

    const wb = XLSX.utils.book_new();
    // O Excel recusa nome de aba com : \ / ? * [ ] e acima de 31 caracteres.
    const aba = (nomeDaColuna.replace(/[:\\/?*[\]]/g, " ").trim() || "Coluna").slice(0, 31);
    XLSX.utils.book_append_sheet(wb, ws, aba);
    const arquivo = nomeDaColuna.replace(/[\\/:*?"<>|]/g, " ").trim() || "coluna";
    const hoje = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `kanban_${arquivo}_${hoje}.xlsx`);
  };

  // LaneHeader estável (criado uma vez) com engrenagem por coluna
  /*
   * Seleção múltipla. `ativo` liga o modo (caixas nos cards e nos cabeçalhos,
   * faixa de ações); `ids` é o que está marcado. Sair do modo limpa tudo —
   * uma seleção invisível que sobrevivesse ao Cancelar apareceria de novo na
   * próxima entrada, com cards que a pessoa nem lembra ter marcado.
   */
  const [selecao, setSelecao] = useState({ ativo: false, ids: new Set() });
  const [destinoDoLote, setDestinoDoLote] = useState("lane0");
  // Funil de destino do lote (2026-10-17): "" = o funil do quadro. Outro
  // funil carrega as colunas dele; o servidor carimba o `pipelineId` da
  // coluna, então o card muda de quadro.
  const [funilDoLote, setFunilDoLote] = useState("");
  const [colunasDoFunilDoLote, setColunasDoFunilDoLote] = useState([]);
  useEffect(() => {
    let ativo = true;
    if (!funilDoLote) {
      setColunasDoFunilDoLote([]);
      return undefined;
    }
    (async () => {
      try {
        const { data } = await api.get("/tags/kanban", {
          params: { pipelineId: Number(funilDoLote) },
        });
        if (ativo) setColunasDoFunilDoLote(data?.lista || []);
      } catch (err) {
        if (ativo) setColunasDoFunilDoLote([]);
      }
    })();
    return () => {
      ativo = false;
    };
  }, [funilDoLote]);
  const [loteEmCurso, setLoteEmCurso] = useState(false);
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);

  const contextoDaSelecao = useMemo(
    () => ({
      ativo: selecao.ativo,
      selecionados: selecao.ids,
      alternar: (id) =>
        setSelecao((s) => {
          const ids = new Set(s.ids);
          if (ids.has(id)) ids.delete(id);
          else ids.add(id);
          return { ...s, ids };
        }),
      alternarMuitos: (lista, marcar) =>
        setSelecao((s) => {
          const ids = new Set(s.ids);
          lista.forEach((id) => (marcar ? ids.add(id) : ids.delete(id)));
          return { ...s, ids };
        }),
    }),
    [selecao]
  );
  // O card é construído uma vez (`construirCard` é ref) e o onClick dele
  // fecha sobre o que existia naquele render; a ref é o que lhe dá o estado
  // de AGORA.
  const selecaoRef = useRef(contextoDaSelecao);
  selecaoRef.current = contextoDaSelecao;

  const sairDaSelecao = () => {
    setSelecao({ ativo: false, ids: new Set() });
    setFunilDoLote("");
    setDestinoDoLote("lane0");
  };

  /*
   * Mudou a busca ou o funil: o que estava marcado deixa de estar.
   *
   * A seleção sobrevivia aos dois. Com a busca, "Excluir N" apagava cards que
   * o filtro tinha escondido — a confirmação mostra só o número. Com o funil,
   * o destino do "Mover" continuava sendo uma coluna do funil anterior.
   */
  useEffect(() => {
    setSelecao((s) => (s.ids.size ? { ...s, ids: new Set() } : s));
    setDestinoDoLote("lane0");
  }, [buscaAplicada, pipelineId, etiquetasFiltro]);

  // Cada funil tem o seu filtro de etiquetas: trocar de funil traz o dele.
  useEffect(() => {
    setEtiquetasFiltro(etiquetasSalvas(user, pipelineId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pipelineId]);

  // As opções do filtro: todas as etiquetas da empresa que NÃO são coluna.
  useEffect(() => {
    let vivo = true;
    api
      .get("/tags/list")
      .then(({ data }) => {
        if (vivo) setOpcoesDeEtiqueta((data || []).filter((t) => !t.kanban));
      })
      .catch(() => {
        // Sem a lista, o painel só não oferece etiquetas; o quadro segue.
      });
    return () => {
      vivo = false;
    };
  }, []);

  /**
   * Mover ou excluir o que está marcado, numa requisição. O servidor faz item
   * a item pelas mesmas implementações do arrastar e do excluir, e devolve
   * quantos foram, quantos já estavam lá e quais falharam — a tela relata os
   * três, porque "pronto!" depois de metade ter falhado é o pior resultado.
   */
  const executarLote = async (acao) => {
    const ticketIds = Array.from(selecao.ids);
    if (!ticketIds.length || loteEmCurso) return;
    setLoteEmCurso(true);
    try {
      const { data } = await api.post("/kanban/tickets/lote", {
        acao,
        ticketIds,
        ...(acao === "mover"
          ? { tagId: destinoDoLote === "lane0" ? null : Number(destinoDoLote) }
          : {}),
      });
      const verbo = acao === "mover" ? "movido" : "excluído";
      const partes = [`${data.ok} ${verbo}${data.ok === 1 ? "" : "s"}`];
      if (data.semMudanca) partes.push(`${data.semMudanca} já estava${data.semMudanca === 1 ? "" : "m"} lá`);
      if (data.falhas.length) {
        partes.push(`${data.falhas.length} falhou${data.falhas.length === 1 ? "" : "aram"}: ${data.falhas
          .slice(0, 3)
          .map((f) => `#${f.ticketId} (${f.motivo})`)
          .join(", ")}${data.falhas.length > 3 ? "…" : ""}`);
        toast.warn(partes.join(" · "), { autoClose: 8000 });
      } else {
        toast.success(partes.join(" · "));
      }
      sairDaSelecao();
      await fetchTickets(jsonString);
    } catch (err) {
      toastError(err);
    } finally {
      setLoteEmCurso(false);
      setConfirmarExclusao(false);
    }
  };

  const CustomLaneHeader = useMemo(
    () => (props) => {
      const meta = laneMetaRef.current[props.id] || { total: 0, count: 0 };
      // Os ids da coluna INTEIRA, não só dos cards montados — é isto que o
      // "marcar todos" do cabeçalho alcança.
      const idsDaColuna = (ticketsPorColuna.current[props.id] || []).map(
        (t) => t.id
      );
      const chaveDoCabecalho =
        props.id === "lane0" ? chaveDaRaia(raiaRef.current.pipelineId) : props.id;
      return (
        /*
          Largura FIXA, na medida do card. A coluna do react-trello se ajusta
          ao conteúdo mais largo, e o título não quebrava: um nome comprido
          ("Orçamento enviado: vidro, tablet, bateria e tampa") alargava a
          coluna além dos cards. Agora o título quebra em até duas linhas e o
          nome inteiro fica no tooltip.
        */
        <div
          style={{
            padding: "4px 2px 8px",
            width: LARGURA_DO_CABECALHO,
            maxWidth: LARGURA_DO_CABECALHO,
            boxSizing: "border-box",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 4,
            }}
          >
            <CheckDaColuna ids={idsDaColuna} />
            <span
              title={props.title}
              style={{
                fontWeight: 700,
                flex: "1 1 auto",
                minWidth: 0,
                overflow: "hidden",
                display: "-webkit-box",
                WebkitLineClamp: 2,
                WebkitBoxOrient: "vertical",
                overflowWrap: "anywhere",
                lineHeight: 1.3,
              }}
            >
              {props.title}
            </span>
            {/* O raio so aparece onde HA automacao: numa coluna sem
                nenhuma ele seria um botao que abre uma lista sempre vazia. */}
            {(automacoesPorColunaRef.current[chaveDoCabecalho] || []).length > 0 && (
              <Tooltip
                title={`${
                  automacoesPorColunaRef.current[chaveDoCabecalho].length
                } automação(ões) neste passo`}
              >
                <IconButton
                  size="small"
                  style={{ color: "inherit", padding: 2, marginLeft: "auto" }}
                  onClick={() => abrirExecucoesRef.current(props)}
                  aria-label="Ver execuções de automação desta coluna"
                >
                  <OfflineBoltOutlinedIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
            <IconButton
              size="small"
              style={{ color: "inherit", padding: 2 }}
              title="Opções da coluna"
              onClick={(e) => openColumnMenuRef.current(e, props)}
            >
              <MoreVertIcon fontSize="small" />
            </IconButton>
          </div>
          <div style={{ fontSize: "0.78rem", opacity: 0.75 }}>
            Total: {formatBRL(meta.total)}
          </div>
          <div style={{ fontSize: "0.72rem", opacity: 0.6 }}>
            {meta.count} negócio{meta.count === 1 ? "" : "s"}
          </div>
          <ParadosDaColuna laneId={props.id} />
        </div>
      );
    },
    []
  );

  const [file, setFile] = useState({ lanes: [] });

  const fetchCardConfig = async () => {
    try {
      const { data } = await api.get("/settings");
      const setting = (data || []).find((s) => s.key === "kanbanCardFields");
      if (setting?.value) {
        setCardFields({ ...DEFAULT_CARD_FIELDS, ...JSON.parse(setting.value) });
      }
      try {
        const opc = (data || []).find((s) => s.key === "presencaAgendamentoOpcoes");
        const lista = JSON.parse(opc?.value || "[]");
        presencaOpcoesRef.current = Array.isArray(lista)
          ? lista.filter((o) => o && String(o.nome || "").trim())
          : [];
      } catch (e) {
        presencaOpcoesRef.current = [];
      }
      // A coluna de fechamento NÃO sai daqui: ela é do FUNIL
      // (`Pipelines.closedTagId`). Ver o efeito logo abaixo.
    } catch (err) {
      // mantém o default se não houver config
    }
  };

  useEffect(() => {
    fetchCardConfig();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /*
   * A coluna de fechamento mostrada é a do FUNIL que está no quadro.
   *
   * Ela morava em `Settings.kanbanClosedTagId` e **ninguém lia isso desde o
   * deploy dos funis** — com dois funis, o "Fechado" do funil de vendas não é o
   * "Serviço finalizado" da assistência, então a escolha virou
   * `Pipelines.closedTagId`. Só que esta tela continuou gravando na chave
   * antiga: o admin escolhia a coluna, via "Configurações do pipeline salvas!"
   * e **nada acontecia** — o card não era movido ao lançar o valor, a conversão
   * não ia para a Meta, e as vendas não contavam no relatório de vendedores nem
   * nas Metas.
   *
   * Medido em 2026-09-25: das 52 empresas, **uma** tinha `Pipelines.closedTagId`
   * — e a CB CONECT tinha a chave antiga preenchida com a coluna "Fechado",
   * prova de que alguém configurou por aqui acreditando que valia.
   */
  useEffect(() => {
    const doFunil = (pipelines || []).find(
      (p) => p.id === (pipelineId || pipelines[0]?.id)
    );
    setClosedTagId(doFunil?.closedTagId ? String(doFunil.closedTagId) : "");
  }, [pipelines, pipelineId]);

  /*
   * Quantas automacoes cada coluna tem — e quais, para o seletor da gaveta.
   *
   * Uma requisicao so, na abertura do quadro: sao 27 automacoes na base
   * inteira. Contar isso no backend por coluna seria um campo a mais numa
   * resposta que ja carrega milhares de cards.
   */
  const [automacoesPorColuna, setAutomacoesPorColuna] = useState({});

  useEffect(() => {
    (async () => {
      try {
        const { data } = await api.get("/kanban-automations");
        const porColuna = {};
        (data || [])
          .filter((a) => a.active)
          .forEach((a) => {
            // Automação sem coluna é da raia "Em aberto" daquele funil.
            const k = a.tagId ? String(a.tagId) : chaveDaRaia(a.pipelineId);
            if (!porColuna[k]) porColuna[k] = [];
            porColuna[k].push({ id: a.id, name: a.name });
          });
        setAutomacoesPorColuna(porColuna);
        automacoesPorColunaRef.current = porColuna;
      } catch (err) {
        // Sem a lista o raio simplesmente nao aparece; o quadro continua.
      }
    })();
  }, []);

  const handleSaveConfig = async () => {
    setSavingConfig(true);
    try {
      await api.put("/settings/kanbanCardFields", {
        value: JSON.stringify(cardFields),
      });
      /*
       * A coluna de fechamento é do FUNIL, e é a MESMA rota que o modal de
       * Funis usa. Duas telas mostram o campo; o dado tem uma casa só — senão
       * uma diz "Fechado" e a outra diz "nenhuma" para a mesma empresa.
       */
      const funilDoQuadro = pipelineId || (pipelines || [])[0]?.id;
      if (funilDoQuadro) {
        await api.put(`/pipelines/${funilDoQuadro}`, {
          closedTagId: Number(closedTagId) || null,
        });
      }
      toast.success("Configurações do pipeline salvas!");
      setConfigOpen(false);
      // A lista de funis carrega o `closedTagId`: sem recarregar, reabrir o
      // modal mostraria o valor anterior.
      fetchPipelines();
    } catch (err) {
      toast.error("Não foi possível salvar a configuração.");
    } finally {
      setSavingConfig(false);
    }
  };

  /*
   * O recorte que vai na requisição.
   *
   * **Sai do `consultaRef`, e não das variáveis de estado.** O efeito do
   * socket é montado com `[socketManager]` nas dependências, então o
   * `fetchTickets` que ele guarda é o do PRIMEIRO render: lendo o estado, uma
   * mensagem qualquer recarregaria o quadro com o funil e o período de quando
   * a tela abriu — desfazendo, um segundo e meio depois, a escolha que a pessoa
   * acabou de fazer. É a mesma armadilha de closure que o `selecaoRef` e o
   * `construirCard` já resolvem neste arquivo.
   */
  const paramsDaConsulta = () => {
    const { pipelineId: funil, periodo: p, campoDeData: campo } =
      consultaRef.current;

    const params = {
      // O servidor confere: só vale para admin e para quem tem "Ver todas as
      // conversas" no cadastro.
      showAll: profile === "admin" || user?.verTodasConversas === true,
      // Sem funil escolhido o servidor cai no padrão da empresa — é o que
      // faz a tela continuar funcionando em quem nunca criou um segundo.
      ...(funil ? { pipelineId: funil } : {}),
    };

    if (p.atalho === "personalizado") {
      // Uma ponta só é aceita de propósito: "de 01/09 até hoje".
      if (p.de) params.dateFrom = p.de;
      if (p.ate) params.dateTo = p.ate;
    } else if (p.atalho && p.atalho !== "tudo") {
      // O atalho vai pelo NOME. Quem o resolve em datas é o servidor, no dia
      // civil do Brasil — o navegador pode estar em outro fuso, ou com o
      // relógio errado.
      params.periodo = p.atalho;
    }

    // O campo só acompanha quando há recorte: sem período ele não decide nada.
    if (params.periodo || params.dateFrom || params.dateTo) {
      params.campoDeData = campo;
    }

    return params;
  };

  const fetchTickets = async (queueIds) => {
    try {
      const { data } = await api.get("/ticket/kanban", {
        params: {
          queueIds: JSON.stringify(queueIds),
          ...paramsDaConsulta(),
        },
      });
      // O período que VALEU, resolvido pelo servidor — é com ele que a faixa
      // escreve as datas. Nulo quando não há recorte.
      setPeriodoNoAr(data.periodo?.de || data.periodo?.ate ? data.periodo : null);
      // Grupos não entram no pipeline (não são leads); filtra aqui para sumir
      // das colunas, das contagens e do CSV de uma vez.
      const doQuadro = (data.tickets || []).filter((t) => !t.isGroup);
      setTickets(doQuadro);
      ultimoQuadro.chave = chaveAtualRef.current;
      ultimoQuadro.tickets = doQuadro;
    } catch (err) {
      console.log(err);
      /*
       * Falhar NÃO apaga o que já estava na tela. Zerar aqui trocava um quadro
       * possivelmente desatualizado por um quadro vazio — e vazio é o que o
       * usuário lê como "sumiu tudo". Só a primeira carga, que não tem nada
       * para preservar, fica mesmo sem cards.
       */
      toastError(err);
    }
  };

  /*
   * Só os cards que MUDARAM, para o tempo real.
   *
   * Cada mensagem de qualquer conversa da empresa baixava o quadro inteiro —
   * 1,7 MB na IBTECH, 3,8 MB na Maxtec (medido em 2026-10-16), a cada 1,5 s
   * num dia de movimento — para trocar um card. Agora o servidor devolve só os
   * pedidos, com o MESMO recorte do quadro (funil, período, atendente), e a
   * troca é feita aqui:
   *
   * - pedido que volta substitui o card (ou entra, se é lead novo);
   * - pedido que NÃO volta saiu do recorte (outro funil, fechado sem conversa,
   *   transferido para outro atendente) e sai do quadro;
   * - a ordem é a do servidor, `updatedAt` desc — o card que mexeu sobe.
   *
   * Falhou? Cai no quadro inteiro, que é o comportamento de antes.
   */
  const fetchCards = async (ids) => {
    try {
      const { data } = await api.get("/ticket/kanban", {
        params: {
          queueIds: JSON.stringify(jsonString),
          ...paramsDaConsulta(),
          ticketIds: JSON.stringify(ids),
        },
      });
      const vieram = (data.tickets || []).filter((t) => !t.isGroup);
      const pedidos = new Set(ids);

      setTickets((anteriores) => {
        const proximos = anteriores
          .filter((t) => !pedidos.has(t.id))
          .concat(vieram)
          .sort(
            (a, b) =>
              new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
          );
        // O cache só acompanha se ainda é o MESMO quadro — trocar de funil no
        // meio da ida não pode gravar os cards de um sobre a chave do outro.
        if (ultimoQuadro.tickets === anteriores) {
          ultimoQuadro.tickets = proximos;
          guardarQuadro(ultimoQuadro.chave, {
            tags: ultimoQuadro.tags,
            tickets: proximos,
          });
        }
        return proximos;
      });
    } catch (err) {
      console.log(err);
      await fetchTickets(jsonString);
    }
  };

  // As duas buscas são independentes — colunas (tags) e cards (tickets) não
  // dependem uma da outra. Encadeadas com `await`, somavam duas idas e voltas
  // à VPS: ~124 ms de rede cada, para consultas que o banco responde em menos
  // de 1 ms. Em paralelo, o custo passa a ser o da mais lenta.
  //
  // `allSettled` e não `all`: se as tags falharem, os cards ainda aparecem.
  const fetchTags = async () => {
    try {
      const [resTags] = await Promise.allSettled([
        api.get("/tags/kanban", {
          params: pipelineId ? { pipelineId } : {},
        }),
        fetchTickets(jsonString),
      ]);

      if (resTags.status === "fulfilled") {
        const lista = resTags.value.data.lista ?? [];
        setTags(lista);
        ultimoQuadro.chave = chaveAtualRef.current;
        ultimoQuadro.tags = lista;
        respondeuRef.current = ultimoQuadro.chave;
        guardarQuadro(ultimoQuadro.chave, {
          tags: ultimoQuadro.tags,
          tickets: ultimoQuadro.tickets,
        });
      } else {
        console.log(resTags.reason);
      }
    } finally {
      // A espera some quando a primeira carga termina — dando certo ou não.
      // Deixá-la ligada num erro prenderia a tela num spinner eterno.
      setCarregando(false);
    }
  };

  /*
   * A lista de funis, para o seletor. Vem uma vez: ela muda só quando alguém
   * mexe no cadastro, e aí o próprio modal manda recarregar.
   */
  const fetchPipelines = async () => {
    try {
      const { data } = await api.get("/pipelines");
      setPipelines(data || []);

      /*
       * O funil salvo pode ter sido APAGADO por outra pessoa. Continuar
       * pedindo por ele deixaria o quadro vazio para sempre, e a pessoa não
       * teria como saber que o problema é a escolha guardada.
       */
      if (pipelineId && !(data || []).some((p) => p.id === pipelineId)) {
        localStorage.removeItem(chaveDoFunilSalvo(user));
        setPipelineId(null);
      }
    } catch (err) {
      // O seletor é acessório: sem ele o quadro cai no funil padrão, que é o
      // comportamento de antes de existirem funis.
      console.log(err);
    }
  };

  useEffect(() => {
    fetchPipelines();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Trocar de funil refaz colunas E cards: os dois são do funil. Trocar o
  // PERÍODO refaz os cards — as colunas vêm de carona, na mesma ida (as duas
  // buscas já saem em paralelo), e custam uma consulta que o banco responde em
  // menos de 1 ms.
  //
  // Sem spinner de propósito: o quadro anterior fica na tela até o novo chegar.
  // Trocá-lo por uma espera em branco a cada escolha de recorte é o que a gente
  // lê como "travou".
  useEffect(() => {
    paginasPorColuna.current = {};

    /*
     * Sem o quadro em memória (primeira abertura depois de um F5 ou login),
     * pinta a cópia guardada no navegador enquanto o servidor responde — ver
     * `helpers/quadroGuardado`. Se o servidor chegar antes, a cópia é
     * ignorada: o que veio dele é mais novo.
     */
    const chave = chaveDoCache(user, pipelineId, chaveDoPeriodo);
    if (user?.id && ultimoQuadro.chave !== chave) {
      lerQuadroGuardado(chave).then((guardado) => {
        if (!guardado || respondeuRef.current === chave) return;
        if (chaveAtualRef.current !== chave) return;
        ultimoQuadro.chave = chave;
        ultimoQuadro.tags = guardado.tags || [];
        ultimoQuadro.tickets = guardado.tickets || [];
        setTags(ultimoQuadro.tags);
        setTickets(ultimoQuadro.tickets);
        setCarregando(false);
      });
    }

    fetchTags();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pipelineId, chaveDoPeriodo]);

  const fetchTagsRef = useRef(fetchTags);
  fetchTagsRef.current = fetchTags;

  // Atualização em tempo real via socket (o Kanban não tinha listener).
  useEffect(() => {
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);

    // recarrega os cards no máximo a cada 1,5s (evita rajada de eventos)
    /*
     * Com a aba ESCONDIDA nada é baixado: cada mensagem de qualquer conversa
     * da empresa recarregava o quadro inteiro (mais de 1 MB nas empresas
     * grandes) para uma tela que ninguém estava olhando. Fica só anotado que
     * há novidade, e o quadro recarrega uma vez quando a aba volta.
     */
    let pendenteAoVoltar = false;
    /*
     * Os cards a atualizar na próxima ida. `null` = o quadro inteiro (socket
     * que voltou, `reload` da sincronização do histórico, evento sem id).
     * Acima de 100 ids também vale o inteiro: é o teto do servidor, e a essa
     * altura uma ida com tudo custa menos que várias picadas.
     */
    let idsPendentes = new Set();
    const scheduleTicketsRefresh = (ticketId) => {
      if (idsPendentes) {
        if (ticketId) idsPendentes.add(ticketId);
        else idsPendentes = null;
        if (idsPendentes && idsPendentes.size > 100) idsPendentes = null;
      }
      if (document.hidden) {
        pendenteAoVoltar = true;
        return;
      }
      if (refreshTimer.current) return;
      refreshTimer.current = setTimeout(() => {
        refreshTimer.current = null;
        const ids = idsPendentes;
        idsPendentes = new Set();
        if (ids && ids.size > 0) fetchCards([...ids]);
        else fetchTickets(jsonString);
      }, 1500);
    };
    const aoMudarVisibilidade = () => {
      if (!document.hidden && pendenteAoVoltar) {
        pendenteAoVoltar = false;
        scheduleTicketsRefresh();
      }
    };
    document.addEventListener("visibilitychange", aoMudarVisibilidade);

    /*
     * `update`, `updateUnread` e `delete` atualizam só aquele card. O `delete`
     * também passa pelo servidor, e não sai direto da tela: ele é emitido
     * para tirar o atendimento de uma ABA da lista (o pedido de avaliação no
     * fechamento usa assim), e o card continua no quadro. Se foi apagado de
     * verdade, o servidor não o devolve e ele sai. O resto (`reload`, ação
     * nova que apareça) é o quadro inteiro — errar para o lado de baixar
     * demais, nunca de menos.
     */
    const onTicket = (data) => {
      const id = data?.ticket?.id || data?.ticketId;
      const acoesDeUmCard = ["update", "updateUnread", "delete"];
      if (acoesDeUmCard.includes(data?.action) && id) {
        scheduleTicketsRefresh(id);
        return;
      }
      scheduleTicketsRefresh();
    };
    /*
     * Só mensagem NOVA mexe no card (última mensagem, não lidas, posição). As
     * `update` — confirmação de entrega/leitura, reação, transcrição, edição —
     * são a maior parte do tráfego e não mudam nada que o card mostre: cada uma
     * recarregava o quadro inteiro.
     */
    const onMessage = (data) => {
      if (data?.action !== "create") return;
      scheduleTicketsRefresh(data?.ticket?.id || data?.message?.ticketId);
    };
    // Pelo ref, e não direto: este efeito roda UMA vez, então um `fetchTags`
    // capturado aqui seria para sempre o do primeiro render — com o funil
    // daquele momento. Depois de trocar de funil, qualquer mudança de coluna
    // recarregava as colunas do funil ANTERIOR sobre os cards do atual, e
    // quase tudo caía em "Em aberto".
    const onTag = () => fetchTagsRef.current(); // muda colunas -> recarrega tudo

    socket.on(`company-${companyId}-ticket`, onTicket);
    socket.on(`company-${companyId}-appMessage`, onMessage);
    socket.on("tag", onTag);
    // Socket que caiu e voltou: o que mudou no intervalo não chega por evento.
    socket.onReconnect(() => scheduleTicketsRefresh());

    return () => {
      document.removeEventListener("visibilitychange", aoMudarVisibilidade);
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
      socket.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socketManager]);

  const popularCards = () => {
    // "Aberto" (lane0): tickets que NÃO estão em nenhuma coluna do Kanban.
    // Antes filtrava por tags.length === 0, então um ticket com uma tag comum
    // (não-kanban) sumia do board. Agora consideramos só as tags de coluna.
    const kanbanTagIds = tags.map((t) => t.id);

    // Etiquetas e busca (aplicadas a todas as colunas).
    const visibleTickets = tickets.filter(
      (t) => passaNasEtiquetas(t) && passaNaBusca(t)
    );

    const filteredTickets = visibleTickets.filter(
      (ticket) =>
        !(ticket.tags || []).some((t) => kanbanTagIds.includes(t.id))
    );

    /*
     * "Última modificação" = o mais recente entre o `updatedAt` do atendimento
     * (mensagem, status, valor) e a ENTRADA na coluna (`TicketTag.createdAt`).
     * Trocar de coluna grava `silent` e não mexe no `updatedAt`, então só ele
     * deixaria o card recém-arrastado no fundo da coluna.
     */
    const ultimaModificacao = (ticket, laneId) => {
      let t = new Date(ticket.updatedAt).getTime() || 0;
      if (laneId !== "lane0") {
        const tag = (ticket.tags || []).find((x) => String(x.id) === laneId);
        const entrada = tag?.TicketTag?.createdAt;
        if (entrada) t = Math.max(t, new Date(entrada).getTime() || 0);
      }
      return t;
    };
    const ordenar = (lista, laneId) => {
      const ordem = ordemGeral;
      if (!ordem) return lista;
      const sinal = ordem === "antigo" ? 1 : -1;
      return [...lista].sort(
        (a, b) => sinal * (ultimaModificacao(a, laneId) - ultimaModificacao(b, laneId))
      );
    };
    const paginas = (laneId) => paginasPorColuna.current[laneId] || 1;

    const buildCard = (ticket) => ({
      id: ticket.id.toString(),
      label: "Ticket nº " + ticket.id.toString(),
      description: (
        <CardSobRolagem
          render={() => (
        <div
          style={{ fontSize: "0.8rem", lineHeight: 1.5, cursor: "pointer" }}
          onClick={() => {
            // No modo de seleção o clique no card MARCA, em vez de abrir os
            // detalhes: marcar trinta cards mirando numa caixa de 16px é o
            // que faz alguém desistir da seleção e arrastar um a um.
            if (selecaoRef.current.ativo) {
              selecaoRef.current.alternar(ticket.id);
              return;
            }
            setDetailsTicket(ticket);
            setDetailsOpen(true);
          }}
        >
          <SeloDeParado ticketId={ticket.id} />
          <CheckDoCard ticketId={ticket.id} />
          {/*
            Número do contato e, à direita, o aviso de que o cliente falou por
            último e ninguém respondeu.

            **O critério é `lastMessageFromMe === false`, e não
            `unreadMessages`.** O contador não conta: os webhooks GRAVAM `1`
            (não incrementam) e ele só zera quando alguém abre a conversa NO
            PAINEL. Onde a equipe responde pelo celular ele nunca zera — medido
            em 2026-09-09, ficava aceso em 96% dos cards da Dtudo1pouco, 92% da
            AlexCell e 79% da Heisentech. Um aviso que aparece em três de cada
            quatro cards não avisa nada.

            `=== false` e não `!ticket.lastMessageFromMe`: NULO quer dizer
            "não se sabe" (atendimento sem mensagem nenhuma), e o falsy
            trataria isso como cliente esperando.

            Ele se atualiza sozinho: o socket `appMessage` já recarrega os
            cards, e o servidor regrava a coluna a cada mensagem nova.
          */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 6,
              color: tom.medio,
            }}
          >
            {/* O número não pode empurrar o badge para fora do card. */}
            <span
              style={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {ticket.contact.number}
            </span>

            {ticket.lastMessageFromMe === false && (
              <span
                className={classes.semResposta}
                title="O cliente falou por último — ninguém respondeu ainda"
                aria-label="Sem resposta"
              />
            )}
          </div>

          <div style={{ marginTop: 2 }}>
            <span
              style={{
                color: Number(ticket.value) > 0 ? tom.valor : tom.destaque,
                fontWeight: 700,
                cursor: "pointer",
              }}
              onClick={(e) => {
                e.stopPropagation();
                setValueTicket({ id: ticket.id, name: ticket.contact.name });
                // Campo VAZIO e "nova venda" quando o card já tem valor: o
                // cliente que volta cai no mesmo card, e o campo preenchido
                // fazia a segunda venda apagar a primeira.
                setValueInput("");
                setValueModo(MODO_NOVA);
                setValueTotal(Number(ticket.value) || 0);
                setValueTinhaValor(Number(ticket.value) > 0);
                setValueMoverFechamento(false);
                setValueTipo(ticket.valueKind || "");
                setValueOpen(true);
              }}
            >
              {Number(ticket.value) > 0 ? formatBRL(ticket.value) : "+ Valor"}
            </span>
          </div>

          {/*
            * Quem assumiu (2026-09-30): a FOTO do atendente (ou as iniciais),
            * que ele mesmo sobe no Perfil. Assumido pelo WhatsApp do aparelho
            * o eco não diz quem foi — aí o card diz só isso, "Assumido no WA".
            * Com dono E assumido pelo aparelho, a foto é do dono e o selo
            * verde avisa que a resposta saiu do celular (pode não ter sido ele).
            */}
          {cardFields.agent && (() => {
            const peloWa = ticket.acceptedVia === "phone" && ticket.status !== "pending";
            if (!ticket.user?.name && !peloWa && !ticket.queue?.name) return null;
            const fila = ticket.queue?.name ? ` · ${ticket.queue.name}` : "";
            return (
              <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4 }}>
                {ticket.user?.name ? (
                  <UserAvatar user={ticket.user} size={20} tooltip={`Assumido por ${ticket.user.name}`} />
                ) : peloWa ? (
                  <Tooltip title="Assumido pelo WhatsApp do aparelho — não dá para saber quem respondeu">
                    <span style={{ width: 20, height: 20, borderRadius: "50%", background: "#25D366", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <WhatsAppIcon style={{ fontSize: 13, color: "#fff" }} />
                    </span>
                  </Tooltip>
                ) : (
                  <PersonOutlineOutlinedIcon style={{ fontSize: 15, color: tom.fraco }} />
                )}
                <span>
                  {ticket.user?.name || (peloWa ? "Assumido no WA" : "Sem responsável")}
                  {fila}
                </span>
                {ticket.user?.name && peloWa && (
                  <Tooltip title="Assumido pelo WhatsApp do aparelho">
                    <WhatsAppIcon style={{ fontSize: 14, color: "#25D366" }} />
                  </Tooltip>
                )}
              </div>
            );
          })()}

          {cardFields.waitTime && (
            <div style={{ display: "flex", alignItems: "center", gap: 4, marginTop: 4, color: tom.fraco }}>
              <AccessTimeOutlinedIcon style={{ fontSize: 15 }} />
              <span>Atualizado {timeAgo(ticket.updatedAt)}</span>
            </div>
          )}

          {/*
            * De onde o lead veio. Fica logo abaixo do responsável e ACIMA das
            * etiquetas de propósito: a origem é um fato do lead, e as
            * etiquetas são a etapa dele no funil — misturar as duas faria a
            * origem parecer mais uma coluna do pipeline.
            *
            * São DUAS fontes atrás deste chip: o referral que a Meta manda no
            * Click-to-WhatsApp e o marcador de texto que a landing page planta
            * no wa.me ("Olá, vim do Google..."). Quem escolhe entre elas é o
            * backend — aqui chega uma coisa só, e `origemDoCard` só escreve.
            *
            * Card sem origem não desenha nada. Escrever "sem origem" em todos
            * os outros encheria o quadro de uma informação que só importa
            * quando existe.
            */}
          {cardFields.ad && origemDoCard(ticket) && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                marginTop: 4,
                color: tom.fraco,
                minWidth: 0,
              }}
              title={origemDoCard(ticket).detalhe}
            >
              <AnnouncementOutlinedIcon
                style={{ fontSize: 15, flexShrink: 0 }}
              />
              {/* O texto do anúncio é uma frase de propaganda inteira: sem o
                  corte por CSS ele quebraria em três linhas e empurraria o
                  resto do card para baixo. O tooltip mostra o que sobrou. */}
              <span
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {origemDoCard(ticket).rotulo}
              </span>
            </div>
          )}

          {cardFields.schedule && ticket.nextSchedule && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                marginTop: 4,
                color: tom.destaque,
                fontWeight: 600,
              }}
            >
              <EventOutlinedIcon style={{ fontSize: 15 }} />
              <span>{formatSchedule(ticket.nextSchedule.sendAt)}</span>
            </div>
          )}

          {/* "Suporte" não é mais coluna (2026-10-17): é a etiqueta da aba
              Suporte, e o card fica na etapa dele. Aparece SEMPRE, mesmo com
              as etiquetas escondidas nos campos do card — é o que diz que
              aquele lead está esperando gente. */}
          {!cardFields.tags &&
            (ticket.tags || []).some(
              (t) => String(t.name || "").trim().toLowerCase() === "suporte"
            ) && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
                {(ticket.tags || [])
                  .filter((t) => String(t.name || "").trim().toLowerCase() === "suporte")
                  .map((t) => (
                    <Tag key={t.id} color={t.color}>
                      {t.name}
                    </Tag>
                  ))}
              </div>
            )}

          {cardFields.tags && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
              {/* Mesma etiqueta do resto do sistema: fundo claro e escrita
                  escura do mesmo matiz. Era Chip com a cor cheia e texto
                  branco — o último ponto que ainda fazia isso. */}
              {ticket.whatsapp?.channel && (
                <Tag color={tom.neutro}>
                  {CHANNEL_LABEL[ticket.whatsapp.channel] || ticket.whatsapp.channel}
                </Tag>
              )}
              {(ticket.tags || []).map((t) => (
                <Tag key={t.id} color={t.color}>
                  {t.name}
                </Tag>
              ))}
            </div>
          )}

          {cardFields.customFields &&
            (ticket.customFields || []).length > 0 && (
              <div
                style={{
                  marginTop: 6,
                  paddingTop: 6,
                  borderTop: `1px dashed ${tom.linha}`,
                }}
              >
                {ticket.customFields.slice(0, 2).map((cf) => (
                  <div
                    key={cf.id}
                    style={{
                      display: "flex",
                      gap: 4,
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    <span style={{ color: tom.fraco, fontWeight: 600 }}>
                      {cf.name}:
                    </span>
                    <span
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {cf.value}
                    </span>
                  </div>
                ))}
                {/* O servidor manda só os dois que aparecem e o TOTAL ao
                    lado (`customFieldsTotal`); a contagem vem dele. Sem o
                    campo (resposta antiga), vale o tamanho da lista. */}
                {(() => {
                  const total = ticket.customFieldsTotal ?? ticket.customFields.length;
                  return total > 2 ? (
                    <div style={{ color: tom.destaque, fontSize: "0.72rem", marginTop: 2 }}>
                      +{total - 2} campo
                      {total - 2 === 1 ? "" : "s"} · clique para ver
                    </div>
                  ) : null;
                })()}
              </div>
            )}

          {/*
            A nota mais recente do atendimento — o "em que pé está" das
            tentativas de contato, à vista sem abrir o card. Uma linha, cortada
            em 80; o histórico inteiro está em Detalhes › Notas. Vem do servidor
            (`ticket.notas`, uma consulta em lote no ListTicketsServiceKanban).
          */}
          {cardFields.notes && ticket.notas?.ultima && (
            <div
              style={{
                marginTop: 6,
                paddingTop: 6,
                borderTop: `1px dashed ${tom.linha}`,
                display: "flex",
                gap: 4,
                alignItems: "flex-start",
                color: tom.fraco,
              }}
              title={`${ticket.notas.ultima.userName || "Nota"}: ${ticket.notas.ultima.note}`}
            >
              <NotesOutlinedIcon style={{ fontSize: 14, marginTop: 1, flexShrink: 0 }} />
              <span
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  minWidth: 0,
                }}
              >
                {ticket.notas.ultima.note.length > 80
                  ? `${ticket.notas.ultima.note.slice(0, 80)}…`
                  : ticket.notas.ultima.note}
              </span>
              {ticket.notas.total > 1 && (
                <span style={{ color: tom.destaque, fontSize: "0.72rem", flexShrink: 0 }}>
                  +{ticket.notas.total - 1}
                </span>
              )}
            </div>
          )}

          {/*
            A tarefa pendente mais próxima do prazo, pintada pela situação
            (vencida em vermelho, hoje em laranja). Vem do servidor
            (`ticket.tarefas`, consulta em lote no ListTicketsServiceKanban);
            o resto está em Detalhes › Tarefas.
          */}
          {cardFields.tasks && ticket.tarefas?.proxima && (() => {
            const p = ticket.tarefas.proxima;
            const cor = (SITUACOES[p.situacao] || SITUACOES.sem_prazo).cor;
            const quando = prazoCurto(p.dueAt);
            return (
              <div
                style={{
                  marginTop: 6,
                  paddingTop: 6,
                  borderTop: `1px dashed ${tom.linha}`,
                  display: "flex",
                  gap: 4,
                  alignItems: "flex-start",
                  color: tom.fraco,
                }}
                title={`Tarefa${p.userName ? ` de ${p.userName}` : ""}: ${p.title}${
                  p.dueAt ? ` — ${prazoCompleto(p.dueAt)}` : ""
                }`}
              >
                <AssignmentTurnedInOutlinedIcon
                  style={{ fontSize: 14, marginTop: 1, flexShrink: 0, color: cor }}
                />
                <span
                  style={{
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    minWidth: 0,
                  }}
                >
                  {quando && (
                    <span style={{ color: cor, fontWeight: 600 }}>{quando} · </span>
                  )}
                  {p.title.length > 60 ? `${p.title.slice(0, 60)}…` : p.title}
                </span>
                {ticket.tarefas.total > 1 && (
                  <span style={{ color: tom.destaque, fontSize: "0.72rem", flexShrink: 0 }}>
                    +{ticket.tarefas.total - 1}
                  </span>
                )}
              </div>
            );
          })()}

          {/*
            Presença no agendamento (02/12/2026). `ticket.presenca` só vem
            para card em coluna de agendamento e com a opção ligada na
            empresa. Sem presença até o limite (horário + tolerância), o card
            vai sozinho para "Não compareceu"; registrada, fica onde está.
          */}
          {ticket.presenca && (() => {
            const p = ticket.presenca;
            const quando = (iso) => {
              const d = new Date(iso);
              const hoje = new Date();
              const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
              return d.toDateString() === hoje.toDateString()
                ? hora
                : `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} ${hora}`;
            };
            if (p.registradaEm) {
              return (
                <div
                  style={{ marginTop: 6, display: "flex", gap: 4, alignItems: "center", color: "#15803D", fontSize: "0.78rem" }}
                  title={p.via === "os" ? "Uma O.S. foi aberta para o cliente perto do horário" : undefined}
                >
                  <HowToRegOutlinedIcon style={{ fontSize: 15 }} />
                  <span>
                    {p.via === "os" ? "O.S. aberta" : "Presença registrada"} às {quando(p.registradaEm)}
                    {p.resultado ? ` · ${p.resultado}` : ""}
                    {p.registradaPor ? ` · ${p.registradaPor}` : ""}
                  </span>
                </div>
              );
            }
            return (
              <div style={{ marginTop: 6 }}>
                <button
                  className={classes.buttonSecundario}
                  style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    registrarPresenca(ticket.id, ticket.contact?.name);
                  }}
                >
                  <HowToRegOutlinedIcon style={{ fontSize: 15 }} />
                  Registrar presença
                </button>
                <div style={{ marginTop: 3, color: tom.fraco, fontSize: "0.72rem" }}>
                  {p.limite
                    ? `Horário ${quando(p.horario)} · sem presença, vai para Não compareceu às ${quando(p.limite)}`
                    : "Sem horário no card: não é movido sozinho"}
                </div>
              </div>
            );
          })()}

          {cardFields.lastMessage && ticket.lastMessage && (
            <div style={{ marginTop: 6, color: tom.fraco, fontStyle: "italic" }}>
              {/*
                O contato compartilhado vira frase ANTES do corte de 60: o
                payload da Cloud API tem quilobytes de JSON e base64, e cortado
                ele viraria um punhado de chaves com reticências.
              */}
              {(() => {
                const previa =
                  resumoDeContatos(
                    lerContatosCompartilhados(ticket.lastMessage)
                  ) ||
                  previaDaLocalizacao(ticket.lastMessage) ||
                  ticket.lastMessage;
                return previa.length > 60 ? `${previa.slice(0, 60)}…` : previa;
              })()}
            </div>
          )}

          {/*
            `alignItems: center` impede que os botões estiquem para a altura
            da linha, e `flexWrap` é a rede: numa raia mais estreita o ícone
            desce para a segunda linha em vez de vazar do card — com
            `nowrap` nos rótulos, o excedente não tem para onde ir.
          */}
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 6,
              marginTop: 8,
            }}
          >
            <button
              className={classes.button}
              onClick={(e) => {
                e.stopPropagation();
                setChatTicketId(ticket.id);
              }}
            >
              Conversa
            </button>
            <button
              className={classes.buttonSecundario}
              onClick={(e) => {
                e.stopPropagation();
                setDetailsTicket(ticket);
                setDetailsOpen(true);
              }}
            >
              {/* "Ver detalhes" virou "Detalhes": com três ações na linha, o
                  "Ver" custava ~30px e não acrescentava sentido nenhum ao
                  lado de "Conversar". */}
              Detalhes
            </button>
            {/*
              Manda o número deste lead para o celular, pelo ntfy — quem for
              ligar recebe a notificação e toca para discar.

              O clique PARA aqui (stopPropagation): o card inteiro é
              clicável, e sem isso abrir o discador viria junto com abrir os
              detalhes.
            */}
            <Tooltip title="Enviar número para o celular">
              <button
                className={classes.buttonIcone}
                aria-label="Enviar número para o celular"
                onClick={(e) => {
                  e.stopPropagation();
                  avisarLigacao(ticket.id);
                }}
              >
                <PhoneOutlinedIcon fontSize="small" />
              </button>
            </Tooltip>
            {/* Ligar DE VERDADE, pela conta de telefonia da loja: só aparece
                quando a empresa conectou a conta (ver o componente). */}
            <LigarAgoraButton
              variante="icone"
              ticketId={ticket.id}
              className={classes.buttonIcone}
            />
          </div>
        </div>
          )}
        />
      ),
      // Contato sem nome (o nome é o telefone) usa o "Nome" da ficha ou do
      // card — o servidor manda `nomeDoLead` só nesse caso.
      title: ticket.nomeDoLead || ticket.contact.name,
      draggable: true,
    });

    const sumValues = (arr) =>
      arr.reduce((s, t) => s + (Number(t.value) || 0), 0);

    const laneMeta = {
      lane0: {
        total: sumValues(filteredTickets),
        count: filteredTickets.length,
      },
    };

    /*
     * A coluna guarda TODOS os seus tickets, mas só os primeiros viram card
     * agora. O resto entra conforme o usuário rola aquela coluna
     * (`onLaneScroll`).
     *
     * Nada é escondido: a contagem no cabeçalho e a soma de valores continuam
     * sendo as do total, e a busca continua varrendo a lista inteira. O que
     * muda é só QUANDO o nó de DOM é criado.
     */
    const raiaOrdenada = ordenar(filteredTickets, "lane0");
    ticketsPorColuna.current = { lane0: raiaOrdenada };
    construirCard.current = buildCard;

    const lanes = [
      {
        id: "lane0",
        title: raia.nome,
        label: filteredTickets.length.toString(),
        cards: raiaOrdenada
          .slice(0, CARDS_POR_PAGINA * paginas("lane0"))
          .map(buildCard),
        currentPage: paginas("lane0"),
        style: {
          backgroundColor: tom.coluna,
          borderTop: `3px solid ${raia.cor || tom.valor}`,
          color: tom.texto,
          // Altura em pixels, medida — ver comentário em `alturaColuna`.
          ...(alturaColuna ? { height: alturaColuna, maxHeight: alturaColuna } : {}),
        },
      },
      ...tags.map((tag) => {
        const tagsTickets = ordenar(
          visibleTickets.filter((ticket) => {
            const tagIds = ticket.tags.map((t) => t.id);
            return tagIds.includes(tag.id);
          }),
          tag.id.toString()
        );

        laneMeta[tag.id.toString()] = {
          total: sumValues(tagsTickets),
          count: tagsTickets.length,
        };

        ticketsPorColuna.current[tag.id.toString()] = tagsTickets;

        return {
          id: tag.id.toString(),
          title: tag.name,
          label: tagsTickets.length.toString(),
          cards: tagsTickets
            .slice(0, CARDS_POR_PAGINA * paginas(tag.id.toString()))
            .map(buildCard),
          currentPage: paginas(tag.id.toString()),
          style: {
            backgroundColor: tom.coluna,
            borderTop: `3px solid ${tag.color || tom.fraco}`,
            color: tom.texto,
            ...(alturaColuna ? { height: alturaColuna, maxHeight: alturaColuna } : {}),
          },
        };
      }),
    ];

    laneMetaRef.current = laneMeta;
    setFile({ lanes });
  };

  /**
   * A coluna chegou ao fim da rolagem e quer a próxima página de cards.
   *
   * O `react-trello` chama isto com a página SEGUINTE (a primeira já veio
   * montada, então a chamada inicial pede a 2) e anexa o que a promessa
   * devolver. Como os tickets já estão todos em memória, não há requisição
   * nenhuma aqui — é só transformar mais um pedaço em card.
   *
   * Devolver `[]` faz a biblioteca parar de pedir naquela coluna, que é
   * exatamente o que deve acontecer quando ela acabou.
   */
  const handleLaneScroll = useCallback((page, laneId) => {
    const todos = ticketsPorColuna.current[laneId] || [];
    const construir = construirCard.current;

    if (!construir) return Promise.resolve([]);

    const inicio = (page - 1) * CARDS_POR_PAGINA;
    const pagina = todos.slice(inicio, inicio + CARDS_POR_PAGINA);
    if (pagina.length) paginasPorColuna.current[laneId] = page;
    return Promise.resolve(pagina.map(construir));
  }, []);

  const handleCardClick = (uuid) => {
    history.push("/tickets/" + uuid);
  };

  // Espera a digitação parar antes de refazer o quadro. 350ms é o intervalo
  // entre teclas de quem digita rápido, então quem está escrevendo um nome
  // inteiro paga UMA reconstrução em vez de uma por letra.
  useEffect(() => {
    const t = setTimeout(() => setBuscaAplicada(search), 350);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    popularCards();
    // `alturaColuna` entra aqui porque ela é medida DEPOIS do primeiro render:
    // sem essa dependência as colunas ficariam com a altura 0 do estado inicial
    // e nunca seriam remontadas com o valor real.
    // `pipelines` porque o nome e a cor da raia saem do funil.
    // `escuro` porque a cor da coluna e do texto dos cards vai INLINE no
    // `file` (via `tom`): sem ele, o botão de modo escuro trocava o resto da
    // tela e as colunas ficavam creme até recarregar a página.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tags, tickets, cardFields, buscaAplicada, alturaColuna, pipelines, ordemGeral, escuro, etiquetasFiltro, opcoesDeEtiqueta]);

  // ATENÇÃO react-trello chama onCardMoveAcrossLanes(fromLaneId, toLaneId, cardId).
  // Portanto os nomes abaixo estão "trocados" em relação ao real:
  //   cardId        => coluna de ORIGEM (fromLaneId)
  //   sourceLaneId  => coluna de DESTINO (toLaneId)  -> é a tag a adicionar
  //   targetLaneId  => id do TICKET (cardId)
  //
  // UMA requisição, e é a mesma que o seletor de etapa do ticket usa.
  //
  // Antes eram três: DELETE das tags de coluna, PUT da nova e POST das
  // automações. Isso tinha dois defeitos. Não era atômico — falhando o PUT
  // depois do DELETE, o card ficava sem coluna nenhuma e o lead sumia do
  // funil. E era um segundo caminho de "trocar de coluna", divergindo do
  // SetTicketKanbanColumnService justamente no que é silencioso.
  //
  // A coluna de origem não é mais enviada: o backend a resolve no banco, o
  // que é mais confiável do que confiar nos parâmetros trocados acima.
  /*
   * Soltar o card na MESMA coluna não faz nada — nem na tela, nem no servidor.
   *
   * Um clique com o mouse tremendo alguns pixels vira um "arraste" para o
   * react-trello, que então reposiciona o card dentro da coluna (e o card
   * parecia pular sozinho ao abrir e fechar os detalhes). Reordenar dentro da
   * coluna nunca teve efeito: a ordem é pela data da última atualização, e
   * voltava ao recarregar. Devolver `false` cancela o movimento antes de ele
   * acontecer, e o `onCardMoveAcrossLanes` nem é chamado.
   */
  const soltarNoMesmoLugar = (cardId, deColuna, paraColuna) =>
    String(deColuna) !== String(paraColuna);

  const handleCardMove = async (cardId, sourceLaneId, targetLaneId) => {
    const ticketId = targetLaneId; // id real do ticket
    const destinationTagId = sourceLaneId; // coluna de destino

    // "Aberto" (lane0) não é uma tag real — tagId null tira o card do funil
    const tagId =
      destinationTagId && destinationTagId !== "lane0"
        ? destinationTagId
        : null;

    try {
      const { data } = await api.put(`/kanban/tickets/${ticketId}/column`, { tagId });
      if (tagId) toast.success(i18n.t("kanban.toasts.added"));
      if (data?.pedirCanalDaVenda) {
        const t = tickets.find((x) => String(x.id) === String(ticketId));
        setPerguntaDeVenda({
          ticketId,
          nome: t?.nomeDoLead || t?.contact?.name || null,
        });
      }
    } catch (err) {
      // O card já se moveu na tela (o react-trello move sozinho). Sem avisar,
      // o usuário acreditaria numa mudança que não foi gravada.
      toastError(err);
      // ... e sem recarregar, o card FICAVA na coluna errada até algum evento
      // de socket reconstruir o quadro. Recarregando, ele volta para onde o
      // servidor diz que está.
      fetchTickets(jsonString);
    }
  };

  // Reordenar colunas (menu ⋮ → mover) e persistir a nova ordem
  const handleLaneMove = async (removedIndex, addedIndex) => {
    const lanes = [...file.lanes];
    const [moved] = lanes.splice(removedIndex, 1);
    lanes.splice(addedIndex, 0, moved);

    const tagIds = lanes
      .map((l) => l.id)
      .filter((id) => id !== "lane0")
      .map((id) => Number(id));

    try {
      await api.put("/tags/reorder", { tagIds });
      // reflete a nova ordem no estado local (rebuilda os cards)
      const reordered = tagIds
        .map((id) => tags.find((t) => String(t.id) === String(id)))
        .filter(Boolean);
      setTags(reordered);
      // A nova ordem entra no cache junto: sem isso, sair e voltar mostraria
      // por um instante a ordem antiga, que se corrigiria sozinha — parecendo
      // que a gravação não pegou.
      ultimoQuadro.tags = reordered;
      toast.success("Ordem das colunas salva!");
    } catch (err) {
      toast.error("Não foi possível salvar a ordem das colunas.");
      await fetchTags();
    }
  };

  /*
   * Posição da coluna do menu no quadro. A raia "Em aberto" (lane0) é sempre
   * a primeira e não se move, então uma coluna do funil vai no mínimo até 1.
   */
  const indiceDaColunaNoMenu = file.lanes.findIndex(
    (l) => String(l.id) === String(colMenuLane.id)
  );
  const moverColunaDoMenu = (direcao) => {
    const destino = indiceDaColunaNoMenu + direcao;
    setColMenuAnchor(null);
    if (indiceDaColunaNoMenu < 1 || destino < 1 || destino >= file.lanes.length) return;
    handleLaneMove(indiceDaColunaNoMenu, destino);
  };

  /** Abre o painel com uma CÓPIA do que está valendo. */
  const abrirFiltros = (alvo) => {
    setRascunho({ ...periodo, campoDeData, etiquetas: etiquetasAtivas });
    setFiltrosAnchor(alvo);
  };

  /*
   * Aplica o recorte e o guarda. O atalho `personalizado` sem nenhuma data
   * deixa o quadro inteiro, em vez de recortar por um palpite nosso.
   */
  const aplicarFiltros = (novo) => {
    const escolhido =
      novo.atalho === "personalizado"
        ? { atalho: novo.atalho, de: novo.de || "", ate: novo.ate || "" }
        : { atalho: novo.atalho, de: "", ate: "" };

    setPeriodo(escolhido);
    setCampoDeData(novo.campoDeData);
    setFiltrosAnchor(null);

    try {
      if (escolhido.atalho === "tudo") {
        localStorage.removeItem(chaveDoPeriodoSalvo(user));
      } else {
        localStorage.setItem(
          chaveDoPeriodoSalvo(user),
          `${escolhido.atalho}|${escolhido.de}|${escolhido.ate}`
        );
      }
      localStorage.setItem("kanbanCampoDeData", novo.campoDeData);
    } catch (e) {
      // Navegador sem localStorage: o recorte vale só nesta visita.
    }

    // Sem `etiquetas` no pedido (o "Limpar" da faixa do período), o filtro
    // de etiquetas fica como está.
    if (Array.isArray(novo.etiquetas)) aplicarEtiquetas(novo.etiquetas);
  };

  /** Aplica e guarda o filtro de etiquetas do funil que está na tela. */
  const aplicarEtiquetas = (ids) => {
    setEtiquetasFiltro(ids);
    try {
      const chave = chaveDasEtiquetasSalvas(user, pipelineId);
      if (ids.length) localStorage.setItem(chave, ids.join(","));
      else localStorage.removeItem(chave);
    } catch (e) {
      // Navegador sem localStorage: o filtro vale só nesta visita.
    }
  };

  /** O recorte está ativo? (é o que decide a faixa de aviso) */
  const temPeriodo =
    periodo.atalho === "personalizado"
      ? Boolean(periodo.de || periodo.ate)
      : Boolean(periodo.atalho && periodo.atalho !== "tudo");

  const handleCreateColumn = async () => {
    if (columnName.trim().length < 3) {
      toast.error("O nome da coluna precisa ter pelo menos 3 caracteres.");
      return;
    }
    setSavingColumn(true);
    try {
      await api.post("/tags", {
        name: columnName.trim(),
        color: columnColor,
        kanban: 1,
        /*
         * A coluna nasce no funil que está NA TELA.
         *
         * Sem este campo o servidor caía no funil padrão da empresa, e criar
         * uma coluna dentro do quadro "Roleta" a punha no "Principal" — ela
         * simplesmente não aparecia onde foi criada. Nulo continua querendo
         * dizer "o padrão", que é o certo quando o seletor está no padrão.
         */
        pipelineId: pipelineId ?? null,
      });
      toast.success("Coluna criada com sucesso!");
      setColumnOpen(false);
      setColumnName("");
      setColumnColor("#682EE3");
      await fetchTags();
    } catch (err) {
      toast.error(
        err?.response?.data?.error || "Não foi possível criar a coluna."
      );
    } finally {
      setSavingColumn(false);
    }
  };

  const handleCreateCard = async () => {
    if (!cardName.trim()) {
      toast.error("Informe o nome do cliente.");
      return;
    }
    if (!cardNumber.replace(/\D/g, "")) {
      toast.error("Informe um número válido.");
      return;
    }
    setSavingCard(true);
    try {
      await api.post("/kanban/cards", {
        name: cardName.trim(),
        number: cardNumber.replace(/\D/g, ""),
        tagId: cardTagId || undefined,
      });
      toast.success("Card criado com sucesso!");
      setCardOpen(false);
      setCardName("");
      setCardNumber("");
      setCardTagId("");
      await fetchTags();
    } catch (err) {
      toast.error(
        err?.response?.data?.error || "Não foi possível criar o card."
      );
    } finally {
      setSavingCard(false);
    }
  };

  return (
    <div className={classes.container}>
      <div className={classes.toolbar}>
        {/*
          O seletor só aparece com MAIS DE UM funil — mesma régua do filtro de
          conexão da lista de atendimentos. Num quadro único ele teria uma
          opção que não separa nada e roubaria largura da barra.
        */}
        {pipelines.length > 1 && (
          <TextField
            select
            size="small"
            variant="outlined"
            label="Funil"
            value={pipelineId || pipelines[0]?.id || ""}
            onChange={(e) => {
              const escolhido = Number(e.target.value) || null;
              setPipelineId(escolhido);
              if (escolhido) {
                localStorage.setItem(chaveDoFunilSalvo(user), escolhido);
              } else {
                localStorage.removeItem(chaveDoFunilSalvo(user));
              }
            }}
            style={{ minWidth: 190 }}
          >
            {pipelines.map((p) => (
              <MenuItem key={p.id} value={p.id}>
                {p.name}
              </MenuItem>
            ))}
          </TextField>
        )}
        <div className={classes.acoesDaBarra}>
        {profile === "admin" && (
          <Button
            variant="outlined"
            color="primary"
            startIcon={<AccountTreeOutlinedIcon />}
            onClick={() => setPipelinesOpen(true)}
          >
            Funis
          </Button>
        )}
        {profile === "admin" && (
          <Button
            variant="contained"
            color="primary"
            startIcon={<ViewColumnOutlinedIcon />}
            onClick={() => setColumnOpen(true)}
          >
            Nova coluna
          </Button>
        )}
        <Button
          variant="outlined"
          color="primary"
          startIcon={<PersonAddOutlinedIcon />}
          onClick={() => setCardOpen(true)}
        >
          Novo card
        </Button>
        {profile === "admin" && (
          <Button
            variant="outlined"
            color="primary"
            startIcon={<ViewWeekOutlinedIcon />}
            onClick={() => setTemplateOpen(true)}
          >
            Usar um modelo
          </Button>
        )}
        <Button
          variant={selecao.ativo ? "contained" : "outlined"}
          color="primary"
          startIcon={<CheckBoxOutlinedIcon />}
          onClick={() =>
            selecao.ativo ? sairDaSelecao() : setSelecao({ ativo: true, ids: new Set() })
          }
        >
          {selecao.ativo ? "Cancelar seleção" : "Selecionar"}
        </Button>
        </div>
        <div className={classes.espacador} />
        {/*
          Os filtros ficam atrás de um ÍCONE, e não num seletor na barra.

          A barra já tem sete controles e o campo de busca; mais um seletor de
          175px a empurrava para a segunda linha. Atrás do funil cabe o que vier
          depois (etiqueta, atendente, conexão) sem a barra crescer de novo — é
          o desenho do CRM que o Fabio usa como referência.

          O ponto no ícone diz que há filtro ligado: um painel fechado esconde
          o que está valendo, e essa é a metade cara do recurso. A outra metade
          é a faixa logo abaixo, que escreve o recorte por extenso.
        */}
        <Tooltip title="Filtros">
          <IconButton
            aria-label="Filtros"
            color={temPeriodo || temEtiquetas ? "primary" : "default"}
            onClick={(e) => abrirFiltros(e.currentTarget)}
          >
            <Badge color="primary" variant="dot" invisible={!temPeriodo && !temEtiquetas}>
              <FilterListOutlinedIcon />
            </Badge>
          </IconButton>
        </Tooltip>
        <TextField
          select
          size="small"
          variant="outlined"
          label="Ordenar"
          value={ordemGeral}
          onChange={(e) => mudarOrdem(e.target.value)}
          style={{ minWidth: 230 }}
          SelectProps={{ displayEmpty: true }}
          InputLabelProps={{ shrink: true }}
        >
          <MenuItem value="">Padrão (última mensagem)</MenuItem>
          <MenuItem value="recente">Última modificação · recentes primeiro</MenuItem>
          <MenuItem value="antigo">Última modificação · antigos primeiro</MenuItem>
        </TextField>
        <TextField
          placeholder="Buscar lead (nome ou número)"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          variant="outlined"
          size="small"
          className={classes.buscaDoQuadro}
          style={{ minWidth: 260 }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" color="disabled" />
              </InputAdornment>
            ),
            endAdornment: search ? (
              <InputAdornment position="end">
                <IconButton
                  aria-label="Limpar busca"
                  size="small"
                  // Limpar aplica na hora, sem esperar o debounce: quem clica
                  // no × quer o quadro inteiro de volta agora, e são as duas
                  // pontas do mesmo estado.
                  onClick={() => {
                    setSearch("");
                    setBuscaAplicada("");
                  }}
                >
                  <span style={{ fontSize: 18, color: tom.fraco }}>×</span>
                </IconButton>
              </InputAdornment>
            ) : null,
          }}
        />
        <Tooltip title="Configurações do pipeline">
          <IconButton aria-label="Configurações do pipeline" color="primary" onClick={() => setConfigOpen(true)}>
            <TuneOutlinedIcon />
          </IconButton>
        </Tooltip>
      </div>

      {/*
        Espera SÓ na primeira carga (sem cache). Voltando ao Kanban, o quadro
        anterior aparece na hora e se atualiza sozinho — trocá-lo por um
        spinner desfaria justamente o que o cache resolve.

        O `boardWrapRef` continua montado por baixo: é dele que sai a medida da
        altura da coluna, e sem ele no DOM a medição nunca aconteceria.
      */}
      {/*
        A faixa de ações da seleção. Fica FORA da barra de ferramentas: ela
        só existe no modo de seleção, e o seletor de coluna mais três botões
        não cabem ao lado da busca sem empurrá-la para fora.
      */}
      {/*
        A faixa do recorte de período.

        Ela existe porque o recorte FICA GUARDADO entre visitas: um filtro que
        esconde card sem se anunciar vira "meus leads sumiram" — e o chamado
        chega dias depois de alguém ter escolhido o período, sem ninguém ligar
        uma coisa à outra. Aqui ele está à vista, com as datas que o servidor
        resolveu e o botão que o desfaz.
      */}
      {/*
        A faixa do destaque dos cards parados: diz quantos, quantos estão
        NESTE funil (o destaque vale para a empresa toda) e desliga.
      */}
      {destacarParados && paradosInfo && (
        <div className={classes.faixaDePeriodo} role="region" aria-label="Cards parados">
          <ReportProblemOutlinedIcon fontSize="small" style={{ color: "#B45309" }} />
          <span style={{ fontWeight: 700 }}>
            {parados.size === 0
              ? "Nenhum card parado. Tudo em dia!"
              : `${parados.size}${paradosInfo.truncado ? "+" : ""} card${parados.size === 1 ? "" : "s"} parado${parados.size === 1 ? "" : "s"} há mais de ${paradosInfo.limiarDias} dias, destacados com o selo laranja`}
          </span>
          {parados.size > 0 && (
            <span style={{ color: tom.fraco }}>
              {(() => {
                const aqui = tickets.filter((t) => parados.has(t.id)).length;
                return aqui === parados.size
                  ? "— mova para a etapa certa ou finalize com o motivo"
                  : `— ${aqui} neste funil; os outros estão em outro funil`;
              })()}
            </span>
          )}
          <div style={{ flex: 1 }} />
          <Button size="small" onClick={limparParados}>
            Limpar destaque
          </Button>
        </div>
      )}

      {/*
        A TARJA DE FILTRO (2026-11-30, pedido de cliente). Uma só, para
        qualquer filtro ligado — período, etiquetas ou busca —, em âmbar e com
        o aviso escrito: as duas faixas antigas (período e etiquetas) eram um
        roxo de 7% que passava despercebido, e a busca não tinha faixa
        nenhuma. O filtro FICA GUARDADO entre visitas, então "meus leads
        sumiram" quase sempre é um filtro que ninguém lembra de ter ligado.
        Cada filtro vira uma ficha com o próprio ×; "Limpar filtros" tira tudo.
      */}
      {(temPeriodo || temEtiquetas || Boolean(termoDaBusca)) && (
        <div className={classes.tarjaDeFiltro} role="alert" aria-label="Filtro ativo">
          <FilterListOutlinedIcon fontSize="small" className={classes.tarjaIcone} />
          <span className={classes.tarjaTitulo}>Filtro ativo</span>
          <span className={classes.tarjaTexto}>
            mostrando {tickets.filter((t) => passaNasEtiquetas(t) && passaNaBusca(t)).length} card
            {tickets.filter((t) => passaNasEtiquetas(t) && passaNaBusca(t)).length === 1 ? "" : "s"}
            {" "}— o quadro não está completo
          </span>
          {temPeriodo && (
            <Chip
              size="small"
              className={classes.tarjaFicha}
              label={
                (campoDeData === "movimentacao" ? "Movimentados" : "Entraram") +
                (periodoNoAr?.de && periodoNoAr?.ate
                  ? ` de ${formatarDia(periodoNoAr.de)} a ${formatarDia(periodoNoAr.ate)}`
                  : periodoNoAr?.de
                  ? ` a partir de ${formatarDia(periodoNoAr.de)}`
                  : periodoNoAr?.ate
                  ? ` até ${formatarDia(periodoNoAr.ate)}`
                  : " no período escolhido")
              }
              onDelete={() => aplicarFiltros({ atalho: "tudo", de: "", ate: "", campoDeData })}
            />
          )}
          {temEtiquetas && (
            <Chip
              size="small"
              className={classes.tarjaFicha}
              label={
                `Etiqueta${etiquetasAtivas.length === 1 ? "" : "s"}: ` +
                etiquetasAtivas
                  .map((id) => (opcoesDeEtiqueta || []).find((o) => o.id === id)?.name || `#${id}`)
                  .join(" ou ")
              }
              onDelete={() => aplicarEtiquetas([])}
            />
          )}
          {Boolean(termoDaBusca) && (
            <Chip
              size="small"
              className={classes.tarjaFicha}
              label={`Busca: "${buscaAplicada.trim()}"`}
              onDelete={() => {
                setSearch("");
                setBuscaAplicada("");
              }}
            />
          )}
          <div style={{ flex: 1 }} />
          {(temPeriodo || temEtiquetas) && (
            <Button size="small" onClick={(e) => abrirFiltros(e.currentTarget)}>
              Alterar
            </Button>
          )}
          <Button
            size="small"
            variant="outlined"
            className={classes.tarjaBotao}
            onClick={() => {
              if (temPeriodo) aplicarFiltros({ atalho: "tudo", de: "", ate: "", campoDeData });
              if (temEtiquetas) aplicarEtiquetas([]);
              setSearch("");
              setBuscaAplicada("");
            }}
          >
            Limpar filtros
          </Button>
        </div>
      )}

      {/* O painel do funil: os filtros do quadro, num lugar só. */}
      <Popover
        open={Boolean(filtrosAnchor)}
        anchorEl={filtrosAnchor}
        onClose={() => setFiltrosAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
      >
        <div className={classes.painelDeFiltros}>
          <div className={classes.tituloDoFiltro}>Filtros</div>

          <TextField
            select
            fullWidth
            size="small"
            variant="outlined"
            label="Período"
            value={rascunho.atalho}
            onChange={(e) =>
              setRascunho((r) => ({
                ...r,
                atalho: e.target.value,
                // Escolher um atalho APAGA as datas: elas ficariam escritas
                // embaixo de "Este mês", contando uma história que o recorte
                // não conta. O contrário — digitar uma data — muda o seletor
                // para "datas escolhidas", pelo mesmo motivo.
                ...(e.target.value === "personalizado" ? {} : { de: "", ate: "" })
              }))
            }
            InputLabelProps={{ shrink: true }}
            margin="dense"
          >
            {PERIODOS.map((p) => (
              <MenuItem key={p.valor} value={p.valor}>
                {p.rotulo}
              </MenuItem>
            ))}
          </TextField>

          {/*
            As DATAS ficam sempre à vista, e não atrás da opção "Escolher as
            datas…" do seletor acima: escolher um intervalo é o pedido original
            ("puxar leads apenas de um período determinado"), e obrigar a achar
            a opção certa num seletor de dez linhas antes de ver o calendário
            esconde justamente o caminho principal.

            Digitar numa das pontas já muda o atalho para "datas escolhidas" —
            os dois campos e o seletor são a MESMA escolha dita de dois jeitos,
            e mantê-los coerentes é o que impede a tela de dizer "Este mês" com
            um intervalo de setembro escrito embaixo.
          */}
          <div style={{ display: "flex", gap: 8 }}>
            <TextField
              type="date"
              fullWidth
              size="small"
              variant="outlined"
              label="De"
              value={rascunho.de}
              onChange={(e) =>
                setRascunho((r) => ({
                  ...r,
                  atalho: "personalizado",
                  de: e.target.value
                }))
              }
              InputLabelProps={{ shrink: true }}
              // O navegador já impede o intervalo invertido. Sem isso, "de
              // 30/09 até 01/09" devolveria um quadro vazio sem dizer por quê.
              inputProps={{ max: rascunho.ate || undefined }}
              margin="dense"
            />
            <TextField
              type="date"
              fullWidth
              size="small"
              variant="outlined"
              label="Até"
              value={rascunho.ate}
              onChange={(e) =>
                setRascunho((r) => ({
                  ...r,
                  atalho: "personalizado",
                  ate: e.target.value
                }))
              }
              InputLabelProps={{ shrink: true }}
              inputProps={{ min: rascunho.de || undefined }}
              margin="dense"
            />
          </div>

          {/*
            Qual data o recorte corta. Só aparece com período escolhido: sem
            recorte ele não decide nada, e um campo que às vezes faz efeito é
            pior do que um que aparece quando serve.
          */}
          {(rascunho.atalho !== "tudo" || rascunho.de || rascunho.ate) && (
            <TextField
              select
              fullWidth
              size="small"
              variant="outlined"
              label="Filtrar data por"
              value={rascunho.campoDeData}
              onChange={(e) =>
                setRascunho((r) => ({ ...r, campoDeData: e.target.value }))
              }
              InputLabelProps={{ shrink: true }}
              margin="dense"
              helperText={
                rascunho.campoDeData === "movimentacao"
                  ? "Quando o lead se mexeu pela última vez."
                  : "Quando o lead entrou. O atendimento REABRE em vez de nascer de novo, então esta é a data da primeira conversa com a pessoa."
              }
            >
              <MenuItem value="criacao">Data de entrada do lead</MenuItem>
              <MenuItem value="movimentacao">Última movimentação</MenuItem>
            </TextField>
          )}

          {/*
            Etiquetas: o card aparece se tiver QUALQUER UMA das escolhidas.
            Só as etiquetas comuns — as colunas de funil ficam fora da lista.
          */}
          <Autocomplete
            multiple
            size="small"
            options={opcoesDeEtiqueta || []}
            loading={!opcoesDeEtiqueta}
            value={(opcoesDeEtiqueta || []).filter((o) =>
              (rascunho.etiquetas || []).includes(o.id)
            )}
            onChange={(e, v) =>
              setRascunho((r) => ({ ...r, etiquetas: v.map((o) => o.id) }))
            }
            getOptionLabel={(o) => o.name}
            getOptionSelected={(o, v) => o.id === v.id}
            noOptionsText="Nenhuma etiqueta"
            renderTags={(value, getTagProps) =>
              value.map((o, index) => (
                <Chip
                  variant="outlined"
                  size="small"
                  label={o.name}
                  style={{
                    backgroundColor: tagTones(o.color).background,
                    color: tagTones(o.color).text,
                    borderColor: tagTones(o.color).border,
                  }}
                  {...getTagProps({ index })}
                />
              ))
            }
            renderInput={(params) => (
              <TextField
                {...params}
                variant="outlined"
                label="Etiquetas"
                margin="dense"
                InputLabelProps={{ shrink: true }}
                placeholder={(rascunho.etiquetas || []).length ? "" : "Todas"}
                helperText="Mostra os cards com qualquer uma das etiquetas escolhidas."
              />
            )}
          />

          <div className={classes.acoesDoFiltro}>
            <Button
              size="small"
              onClick={() =>
                aplicarFiltros({
                  atalho: "tudo",
                  de: "",
                  ate: "",
                  campoDeData: rascunho.campoDeData,
                  etiquetas: []
                })
              }
            >
              Limpar
            </Button>
            <div style={{ flex: 1 }} />
            <Button size="small" onClick={() => setFiltrosAnchor(null)}>
              Cancelar
            </Button>
            <Button
              size="small"
              color="primary"
              variant="contained"
              onClick={() => aplicarFiltros(rascunho)}
            >
              Aplicar
            </Button>
          </div>
        </div>
      </Popover>

      {selecao.ativo && (
        <div className={classes.faixaDeSelecao} role="region" aria-label="Ações da seleção">
          <span style={{ fontWeight: 700 }}>
            {selecao.ids.size} card{selecao.ids.size === 1 ? "" : "s"} selecionado
            {selecao.ids.size === 1 ? "" : "s"}
          </span>
          <span style={{ color: tom.fraco }}>
            — clique nos cards, ou na caixa do cabeçalho para a coluna inteira
          </span>
          <div style={{ flex: 1 }} />
          {pipelines.length > 1 && (
            <TextField
              select
              size="small"
              variant="outlined"
              label="Funil"
              value={funilDoLote}
              onChange={(e) => {
                setFunilDoLote(e.target.value);
                // Coluna de um funil não vale no outro.
                setDestinoDoLote(e.target.value ? "" : "lane0");
              }}
              style={{ minWidth: 180 }}
            >
              <MenuItem value="">Este funil</MenuItem>
              {pipelines
                .filter((p) => p.id !== (pipelineId || pipelines[0]?.id))
                .map((p) => (
                  <MenuItem key={p.id} value={String(p.id)}>
                    {p.name}
                  </MenuItem>
                ))}
            </TextField>
          )}
          <TextField
            select
            size="small"
            variant="outlined"
            label="Mover para"
            value={destinoDoLote}
            onChange={(e) => setDestinoDoLote(e.target.value)}
            style={{ minWidth: 200 }}
          >
            {/* "Em aberto" só no funil do quadro: sem coluna não há como
                carimbar o funil de destino. */}
            {!funilDoLote && <MenuItem value="lane0">{i18n.t("kanban.open")}</MenuItem>}
            {(funilDoLote ? colunasDoFunilDoLote : tags).map((t) => (
              <MenuItem key={t.id} value={String(t.id)}>
                {t.name}
              </MenuItem>
            ))}
          </TextField>
          <Button
            variant="contained"
            color="primary"
            disabled={!selecao.ids.size || loteEmCurso || destinoDoLote === ""}
            onClick={() => executarLote("mover")}
          >
            Mover
          </Button>
          {profile === "admin" && (
            <Button
              variant="outlined"
              disabled={!selecao.ids.size || loteEmCurso}
              onClick={() => setConfirmarExclusao(true)}
              style={{ color: selecao.ids.size ? "#B3261E" : undefined, borderColor: "currentColor" }}
            >
              Excluir
            </Button>
          )}
        </div>
      )}

      <div className={classes.boardWrap} ref={boardWrapRef}>
        {carregando ? (
          <ContentLoading />
        ) : (
          <ParadosContext.Provider value={parados}>
          <SelecaoContext.Provider value={contextoDaSelecao}>
            <Board
              data={file}
              draggable
              // Coluna NÃO se arrasta: pegar o card pela borda arrastava a
              // coluna inteira sem querer. Mover coluna agora é pelo menu (⋮).
              laneDraggable={false}
              cardDraggable
              onCardMoveAcrossLanes={handleCardMove}
              handleDragEnd={soltarNoMesmoLugar}
              onLaneScroll={handleLaneScroll}
              components={{ LaneHeader: CustomLaneHeader }}
              style={{ backgroundColor: "transparent", height: "100%" }}
            />
          </SelecaoContext.Provider>
          </ParadosContext.Provider>
        )}
      </div>

      <ConfirmationModal
        title={`Excluir ${selecao.ids.size} atendimento${selecao.ids.size === 1 ? "" : "s"}?`}
        open={confirmarExclusao}
        onClose={() => setConfirmarExclusao(false)}
        onConfirm={() => executarLote("excluir")}
      >
        A conversa inteira de cada um vai junto — mensagens, linha do tempo e
        campos do card. Não tem como desfazer. O contato continua no cadastro.
      </ConfirmationModal>

      {/* Dialog: Nova coluna */}
      <Dialog open={columnOpen} onClose={() => setColumnOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Nova coluna</DialogTitle>
        <DialogContent>
          <div style={{ display: "flex", gap: 12, alignItems: "center", paddingTop: 4 }}>
            <TextField
              label="Nome da coluna"
              value={columnName}
              onChange={(e) => setColumnName(e.target.value)}
              variant="outlined"
              margin="dense"
              fullWidth
              autoFocus
            />
            <TextField
              label="Cor"
              type="color"
              value={columnColor}
              onChange={(e) => setColumnColor(e.target.value)}
              variant="outlined"
              margin="dense"
              className={classes.colorField}
            />
          </div>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setColumnOpen(false)} color="secondary">
            Cancelar
          </Button>
          <Button onClick={handleCreateColumn} color="primary" variant="contained" disabled={savingColumn}>
            Criar
          </Button>
        </DialogActions>
      </Dialog>

      {/* Menu (⋮) da coluna */}
      <Menu
        anchorEl={colMenuAnchor}
        open={Boolean(colMenuAnchor)}
        onClose={() => setColMenuAnchor(null)}
      >
        {/* Estrutura do funil é do admin (o servidor recusa os demais);
            ao atendente sobra a planilha. */}
        {profile === "admin" && (
          <MenuItem onClick={handleEditColumn}>Editar coluna</MenuItem>
        )}
        <MenuItem onClick={handleDownloadPlanilha}>Baixar planilha (Excel)</MenuItem>
        {profile === "admin" && colMenuLane.id !== "lane0" && (
          <MenuItem onClick={handleDuplicateColumn}>Duplicar coluna</MenuItem>
        )}
        {profile === "admin" && colMenuLane.id !== "lane0" && (
          <MenuItem
            disabled={indiceDaColunaNoMenu <= 1}
            onClick={() => moverColunaDoMenu(-1)}
          >
            ← Mover para a esquerda
          </MenuItem>
        )}
        {profile === "admin" && colMenuLane.id !== "lane0" && (
          <MenuItem
            disabled={indiceDaColunaNoMenu >= file.lanes.length - 1}
            onClick={() => moverColunaDoMenu(1)}
          >
            Mover para a direita →
          </MenuItem>
        )}
      </Menu>

      <SaleChannelDialog
        open={Boolean(perguntaDeVenda)}
        ticketId={perguntaDeVenda?.ticketId}
        nome={perguntaDeVenda?.nome}
        onClose={() => setPerguntaDeVenda(null)}
        onSaved={() => fetchTickets(jsonString)}
      />

      {/* Conversa com o lead, sem sair do quadro */}
      <KanbanChatDrawer
        open={Boolean(chatTicketId)}
        ticketId={chatTicketId}
        onClose={() => setChatTicketId(null)}
        onTicketChanged={() => fetchTickets(jsonString)}
      />

      {/* Gaveta: o que as automacoes desta coluna ja fizeram */}
      <AutomationRunsDrawer
        open={Boolean(execucoesDaColuna)}
        coluna={execucoesDaColuna}
        automacoes={
          execucoesDaColuna
            ? automacoesPorColuna[execucoesDaColuna.chave || execucoesDaColuna.id] || []
            : []
        }
        onClose={() => setExecucoesDaColuna(null)}
      />

      {/* Modal: modelos de pipeline (cria as colunas de uma vez) */}
      <KanbanTemplateModal
        open={templateOpen}
        onClose={() => setTemplateOpen(false)}
        tags={tags}
        pipelineId={pipelineId}
        onApplied={() => fetchTags()}
      />

      {/* Modal: os funis da empresa */}
      <PipelinesModal
        open={pipelinesOpen}
        onClose={() => setPipelinesOpen(false)}
        pipelines={pipelines}
        columns={tags}
        pipelineAtivo={pipelineId}
        onChanged={(novoId) => {
          fetchPipelines();
          if (novoId !== undefined) {
            setPipelineId(novoId);
            if (novoId) {
              localStorage.setItem(chaveDoFunilSalvo(user), novoId);
            } else {
              localStorage.removeItem(chaveDoFunilSalvo(user));
            }
          } else {
            fetchTags();
          }
        }}
      />

      {/* Modal: Configurações da Coluna (Gerais / Automações / Integrações) */}
      <ColumnConfigModal
        open={columnConfigOpen}
        onClose={() => setColumnConfigOpen(false)}
        tag={columnConfigTag}
        tags={tags}
        onChanged={() => {
          fetchTags();
          if (columnConfigTag?.raia) fetchPipelines();
        }}
      />

      {/* Modal: Detalhes do card */}
      <Dialog
        open={!!presencaPopup}
        onClose={() => !presencaEnviando && setPresencaPopup(null)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Como foi a visita?</DialogTitle>
        <DialogContent>
          {presencaPopup?.nome && (
            <Typography variant="body2" style={{ marginBottom: 12, opacity: 0.75 }}>
              {presencaPopup.nome}
            </Typography>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {presencaOpcoesRef.current.map((o) => (
              <Button
                key={o.nome}
                variant="outlined"
                color="primary"
                disabled={presencaEnviando}
                onClick={() => registrarPresenca(presencaPopup.ticketId, presencaPopup.nome, o.nome)}
                style={{ justifyContent: "flex-start", textTransform: "none" }}
              >
                {o.nome}
              </Button>
            ))}
          </div>
          <Typography variant="caption" style={{ display: "block", marginTop: 12, opacity: 0.7 }}>
            A presença fica registrada com o resultado escolhido. Se a opção tiver coluna configurada, o card vai
            para ela.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPresencaPopup(null)} disabled={presencaEnviando}>
            Cancelar
          </Button>
        </DialogActions>
      </Dialog>
      <CardDetailsModal
        open={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        ticket={detailsTicket}
        onChanged={() => fetchTickets(jsonString)}
        onValueSaved={(data) => {
          // Mesmo fluxo do "+ Valor" do card: a venda fechou agora, pergunta
          // como ela foi feita.
          if (data?.pedirCanalDaVenda && detailsTicket) {
            setPerguntaDeVenda({
              ticketId: detailsTicket.id,
              nome: detailsTicket.nomeDoLead || detailsTicket.contact?.name || "",
            });
          }
        }}
        onOpenTicket={(uuid) => handleCardClick(uuid)}
        onCall={(id) => avisarLigacao(id)}
        onChat={(id) => {
          // O card FICA aberto: a conversa abre por cima, e fechá-la devolve a
          // pessoa às informações do lead que ela estava olhando.
          setChatTicketId(id);
        }}
      />

      {/* Dialog: Valor do negócio */}
      <Dialog open={valueOpen} onClose={() => setValueOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Valor do negócio{valueTicket.name ? ` · ${valueTicket.name}` : ""}</DialogTitle>
        <DialogContent>
          {valueTinhaValor && (
            <ModoDoValor
              modo={valueModo}
              total={valueTotal}
              onChange={(m) => {
                setValueModo(m);
                setValueInput(m === MODO_CORRIGIR ? String(valueTotal) : "");
              }}
            />
          )}
          <TextField
            label={valueTinhaValor && valueModo === MODO_NOVA ? "Valor desta venda (R$)" : "Valor (R$)"}
            type="number"
            value={valueInput}
            onChange={(e) => setValueInput(e.target.value)}
            variant="outlined"
            margin="dense"
            fullWidth
            autoFocus
            placeholder="0,00"
          />
          {tipoDoValorLigado && <TipoDoValorSelect value={valueTipo} onChange={setValueTipo} />}
          {/* Em todo lançamento: o card com valor (orçamento) também fecha quando
              a venda acontece. Desmarcada, nunca move. */}
          {(
            <FormControlLabel
              control={
                <Checkbox
                  color="primary"
                  checked={valueMoverFechamento}
                  onChange={(e) => setValueMoverFechamento(e.target.checked)}
                />
              }
              label="Venda fechada: mover o card para a coluna de fechamento"
            />
          )}
          <Typography variant="caption" color="textSecondary" component="div">
            Só conta como venda (relatórios, metas e comissão) quando o card
            está na coluna de fechamento.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setValueOpen(false)} color="secondary">
            Cancelar
          </Button>
          <Button
            onClick={handleSaveValue}
            color="primary"
            variant="contained"
            disabled={savingValue}
          >
            Salvar
          </Button>
        </DialogActions>
      </Dialog>

      {/* Dialog: Configurações do pipeline */}
      <Dialog open={configOpen} onClose={() => setConfigOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Configurações do pipeline</DialogTitle>
        <DialogContent>
          <p style={{ marginTop: 0, color: tom.fraco, fontSize: "0.85rem" }}>
            Escolha quais informações aparecem nos cards do pipeline (vale para
            toda a empresa).
          </p>
          {CARD_FIELDS.map((f) => (
            <div key={f.key}>
              <FormControlLabel
                control={
                  <Switch
                    color="primary"
                    checked={!!cardFields[f.key]}
                    onChange={(e) =>
                      setCardFields((prev) => ({
                        ...prev,
                        [f.key]: e.target.checked,
                      }))
                    }
                  />
                }
                label={f.label}
              />
            </div>
          ))}

          <div style={{ marginTop: 20 }}>
            <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>
              Coluna de fechamento
              {(() => {
                const f = (pipelines || []).find(
                  (p) => p.id === (pipelineId || pipelines[0]?.id)
                );
                return f ? ` — funil ${f.name}` : "";
              })()}
            </div>
            <p style={{ marginTop: 4, color: tom.fraco, fontSize: "0.85rem" }}>
              É o que o sistema entende por <b>venda fechada</b>: card com valor
              nesta coluna conta como venda nas Metas, nos relatórios e na
              comissão, e a conversão volta para a Meta e o Google. Lançar o
              valor com "Venda fechada" move o card para cá (a menos que ele já
              esteja em outra coluna de fechamento).
              <br />
              <b>Mais de uma coluna de fechamento?</b> No menu da coluna, abra{" "}
              <b>Editar coluna</b> e escolha em "Esta coluna significa" a opção{" "}
              <b>Fechamento</b>. Todas as marcadas contam como venda.
            </p>
            <FormControl variant="outlined" margin="dense" fullWidth>
              <InputLabel id="closed-column-label">
                Coluna principal de fechamento
              </InputLabel>
              <Select
                labelId="closed-column-label"
                label="Coluna principal de fechamento"
                value={closedTagId}
                disabled={profile !== "admin"}
                onChange={(e) => setClosedTagId(e.target.value)}
              >
                <MenuItem value="">
                  <em>Não mover (desligado)</em>
                </MenuItem>
                {tags.map((tag) => (
                  <MenuItem key={tag.id} value={String(tag.id)}>
                    {tag.name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </div>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfigOpen(false)} color="secondary">
            Cancelar
          </Button>
          <Button
            onClick={handleSaveConfig}
            color="primary"
            variant="contained"
            disabled={savingConfig}
          >
            Salvar
          </Button>
        </DialogActions>
      </Dialog>

      {/* Dialog: Novo card */}
      <Dialog open={cardOpen} onClose={() => setCardOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Novo card de cliente</DialogTitle>
        <DialogContent>
          <TextField
            label="Nome do cliente"
            value={cardName}
            onChange={(e) => setCardName(e.target.value)}
            variant="outlined"
            margin="dense"
            fullWidth
            autoFocus
          />
          <TextField
            label="Número (DDI + DDD + número)"
            value={cardNumber}
            onChange={(e) => setCardNumber(e.target.value)}
            variant="outlined"
            margin="dense"
            fullWidth
            placeholder="5511999999999"
          />
          <FormControl variant="outlined" margin="dense" fullWidth>
            <InputLabel id="card-column-label">Coluna</InputLabel>
            <Select
              labelId="card-column-label"
              label="Coluna"
              value={cardTagId}
              onChange={(e) => setCardTagId(e.target.value)}
            >
              <MenuItem value="">
                <em>{i18n.t("kanban.open")}</em>
              </MenuItem>
              {tags.map((tag) => (
                <MenuItem key={tag.id} value={tag.id}>
                  {tag.name}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCardOpen(false)} color="secondary">
            Cancelar
          </Button>
          <Button onClick={handleCreateCard} color="primary" variant="contained" disabled={savingCard}>
            Criar
          </Button>
        </DialogActions>
      </Dialog>
    </div>
  );
};

export default Kanban;
