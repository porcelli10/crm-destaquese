import React, { useContext, useEffect, useReducer, useState } from "react";
import { Link as RouterLink, useLocation } from "react-router-dom";

import ListItem from "@material-ui/core/ListItem";
import ListItemIcon from "@material-ui/core/ListItemIcon";
import ListItemText from "@material-ui/core/ListItemText";
import Divider from "@material-ui/core/Divider";
import { Badge, Collapse, List, Tooltip } from "@material-ui/core";
/*
 * Os icones do menu sao do LUCIDE, e nao do Material-UI, por um motivo
 * tecnico: os do MUI sao PREENCHIDOS. O `DashboardOutlined` e um `<path>`
 * unico com `fill: currentColor` — o visual de contorno vem do formato do
 * preenchimento, nao de um traco. Nenhum icone da biblioteca usa `stroke`.
 *
 * Sem traco nao existe traco se desenhando: a animacao de `stroke-dasharray`
 * precisa de uma linha para percorrer. Forcando `stroke` num icone preenchido,
 * o desenho sai DOBRADO — ele tracaria o contorno de dentro e o de fora da
 * mesma forma.
 *
 * O Lucide e tracado (`fill: none, stroke: currentColor`) e ja estava
 * instalado, dentro do `react-icons` — nenhuma dependencia nova. A regra do
 * CLAUDE.md continua valendo em espirito (icone de contorno, nunca emoji); o
 * que muda e de qual biblioteca ele vem.
 */
import {
  LuActivity,
  LuArrowLeftRight,
  LuBarChart3,
  LuChevronDown,
  LuChevronRight,
  LuChevronUp,
  LuClipboardCheck,
  LuClock,
  LuCode,
  LuContact,
  LuDices,
  LuFileText,
  LuGauge,
  LuKanbanSquare,
  LuLayoutDashboard,
  LuList,
  LuMegaphone,
  LuMessageCircle,
  LuMessagesSquare,
  LuPackage,
  LuReceipt,
  LuFileCheck,
  LuSend,
  LuSettings,
  LuShare2,
  LuSmartphone,
  LuSmartphoneCharging,
  LuBike,
  LuListOrdered,
  LuTag,
  LuTarget,
  LuTrendingUp,
  LuTruck,
  LuUser,
  LuUsers,
  LuUserCheck,
  LuCheckCircle,
  LuFileClock,
  LuWallet,
  LuWrench,
  LuZap,
  LuCoins,
  LuSparkles,
  LuCalendarCheck
} from "react-icons/lu";

import { i18n } from "../translate/i18n";
import { WhatsAppsContext } from "../context/WhatsApp/WhatsAppsContext";
import { AuthContext } from "../context/Auth/AuthContext";
import { Can } from "../components/Can";
import { SocketContext } from "../context/Socket/SocketContext";
import { isArray } from "lodash";
import api from "../services/api";
import {
  ROTAS_DO_GRUPO,
  CHAVE_MENU_OCULTO,
  lerMenuOculto,
  todasOcultas,
} from "../helpers/itensDoMenu";
import toastError from "../errors/toastError";
import { makeStyles, useTheme } from "@material-ui/core/styles";
import Typography from "@material-ui/core/Typography";

/*
 * O menu inteiro tinha as cores do modo claro cravadas: rótulo `#3A3A42`,
 * ícone `#6B6B72`, subtítulo `#999`. Sobre a sidebar escura isso é tinta
 * escura em fundo escuro — o menu ficava praticamente ilegível, e o marcador
 * do item ativo (`#682EE3`) dava 2,5:1 contra o fundo.
 *
 * Agora tudo vem do tema. O item ativo continua sendo marcador esquerdo +
 * fundo tingido, como manda o Editorial Bold; o que muda é que os dois modos
 * têm a sua versão do roxo.
 */
const useStyles = makeStyles((theme) => ({
  /*
   * O ícone do menu reage ao mouse: cresce 10% e anda 2px para a direita, na
   * mesma direção do marcador do item ativo.
   *
   * ## Por que a regra mora AQUI, e não no `listItem`
   *
   * Os dois cabeçalhos de submenu (Campanhas, Fluxos) montam o `ListItem` na
   * mão e não passam pelo `ListItemLink`. Pendurada lá, a animação faltaria
   * neles — e menu onde parte dos ícones reage lê como defeito, não como
   * estilo. O `menuWrapper` embrulha o menu inteiro, então a regra alcança
   * todos os caminhos e continua alcançando o próximo item que alguém
   * acrescentar sem usar o componente.
   *
   * ## Só o MOVIMENTO, sem trocar a cor
   *
   * O roxo é reservado para ação e estado ATIVO — é ele que diz em qual tela
   * você está. Tingir o item que está só sob o cursor embaralharia esse sinal;
   * foi o roxo espalhado em tudo que deixou a interface com cara antiga.
   *
   * `0.15s ease` é a mesma duração do fundo do item e a do card da lista de
   * atendimentos. Uma terceira duração faria o fundo e o ícone chegarem em
   * tempos diferentes no mesmo gesto.
   *
   * Vale mais com o menu RECOLHIDO, onde o rótulo some e o ícone fica sozinho:
   * ali ele é o único alvo, e passa a confirmar o que está sob o cursor antes
   * de o tooltip aparecer.
   */
  menuWrapper: {
    "& .MuiListItemIcon-root": {
      minWidth: 40,
      // A cor vem do grupo (`--cor-do-grupo`, posta pelo Grupo); fora de
      // grupo, a tinta de sempre.
      color: `var(--cor-do-grupo, ${theme.palette.tintaSuave})`,
    },
    "& .MuiListItemIcon-root svg": {
      fontSize: 21,
      /*
       * O Lucide desenha com traço 2. Em 21px isso fica mais pesado que o
       * contorno preenchido do MUI que estava aqui antes — 1,75 devolve o peso
       * de linha anterior e mantém o menu sóbrio, como manda o Editorial Bold.
       */
      strokeWidth: 1.75,
      transition: "transform 0.15s ease",
    },
    /*
     * `--traco` é o comprimento do traço, medido em JS por
     * `useComprimentoDosTracos` e guardado em cada forma.
     *
     * Ele precisa ser POR FORMA, e não um número fixo: cada ícone tem
     * comprimento diferente, e um ícone tem várias formas (o `LuLayoutDashboard`
     * são quatro retângulos). Com um valor único, cada forma desenharia numa
     * velocidade diferente e algumas apareceriam pelo fim.
     *
     * Enquanto a medida não chega, `var(--traco)` é inválido e o navegador
     * ignora a propriedade — o ícone aparece inteiro, que é o estado certo.
     */
    "& .MuiListItemIcon-root svg > *": {
      strokeDasharray: "var(--traco)",
      strokeDashoffset: 0,
    },
    /*
     * `@media (hover: hover)` porque no celular não existe passar o mouse: sem
     * a guarda, o toque aplica o estado e ele fica GRUDADO até o toque
     * seguinte — o ícone ficaria maior e torto no meio do menu.
     *
     * `prefers-reduced-motion` não precisa de guarda aqui: o `index.css` já
     * derruba a duração de toda transição E de toda animação, com `!important`.
     */
    "@media (hover: hover)": {
      "& .MuiListItem-root:hover .MuiListItemIcon-root svg": {
        transform: "translateX(2px) scale(1.1)",
      },
      /*
       * ANIMAÇÃO, e não transição, e isso não é escolha de estilo.
       *
       * O estado de repouso é o ícone inteiro (offset 0). "Redesenhar" quer
       * dizer voltar ao começo (offset = comprimento) e correr até o fim — um
       * salto seguido de um percurso. Transição não sabe saltar: ela
       * interpolaria de 0 a 0 e nada aconteceria.
       *
       * Ao tirar o mouse a animação simplesmente sai, e a forma volta ao
       * offset 0 do repouso — o ícone NÃO se desenha ao contrário. Fosse por
       * transição, os itens por onde o mouse passou ficariam meio apagados.
       */
      "& .MuiListItem-root:hover .MuiListItemIcon-root svg > *": {
        animation: "$desenhar 0.55s ease-in-out",
      },
    },
    "& .MuiListItemText-primary": {
      fontSize: 14,
      fontWeight: 500,
    },
  },
  ListSubheader: {
    height: 26,
    marginTop: "-15px",
    marginBottom: "-10px",
    fontSize: "10px",
    fontWeight: 700,
    letterSpacing: "1.2px",
    textTransform: "uppercase",
    color: theme.palette.tintaFraca,
  },
  listItem: {
    borderLeft: "3px solid transparent",
    borderRadius: "0 8px 8px 0",
    margin: "2px 8px 2px 0",
    paddingLeft: "13px",
    transition: "background 0.15s ease",
    "& .MuiListItemIcon-root": {
      minWidth: 40,
      color: `var(--cor-do-grupo, ${theme.palette.tintaSuave})`,
    },
    "& .MuiListItemIcon-root svg": {
      fontSize: 21,
    },
    "& .MuiListItemText-primary": {
      fontSize: 14,
      fontWeight: 500,
      color: theme.palette.type === "light" ? "#3A3A42" : theme.palette.tinta,
    },
    "&.Mui-selected": {
      borderLeft: `3px solid ${theme.palette.primary.main}`,
      backgroundColor: theme.palette.marcaSuave,
      "& .MuiListItemIcon-root": {
        color: theme.palette.primary.main,
      },
      "& .MuiListItemText-primary": {
        color: theme.palette.primary.main,
        fontWeight: 600,
      },
    },
    "&.Mui-selected:hover": {
      backgroundColor: theme.palette.marcaSuaveForte,
    },
    "&:hover": {
      backgroundColor: theme.palette.type === "light"
        ? "rgba(0, 0, 0, 0.04)"
        : "rgba(255, 255, 255, 0.06)",
    },
  },
  // Item de submenu (Campanhas › Listagem): recuado, para ler como filho.
  subitem: {
    paddingLeft: 28,
  },
  /*
   * Cabeçalho de grupo: o mesmo vocabulário do antigo "ADMINISTRAÇÃO"
   * (uppercase 10px, letter-spacing 1.2px, tinta fraca), agora clicável. O
   * chevron é o único sinal de que ele abre e fecha; sem fundo nem roxo — o
   * roxo é do item ativo, e um cabeçalho não é uma tela.
   */
  grupo: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    width: "100%",
    border: 0,
    background: "transparent",
    cursor: "pointer",
    padding: "10px 12px 4px 16px",
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: "1.2px",
    textTransform: "uppercase",
    color: theme.palette.tintaFraca,
    fontFamily: "inherit",
    textAlign: "left",
    "&:hover": { color: theme.palette.tintaSuave },
    "& svg": { fontSize: 14 },
  },
  // Com o menu recolhido não há rótulo para o cabeçalho: um fio no lugar
  // dele separa os grupos sem ocupar a coluna de ícones.
  fioDoGrupo: {
    margin: "6px 12px",
  },
  "@keyframes desenhar": {
    from: { strokeDashoffset: "var(--traco)" },
    to: { strokeDashoffset: 0 },
  },
}));

/**
 * Mede o comprimento do traço de cada forma dos ícones e guarda em `--traco`.
 *
 * ## Por que medir, em vez de cravar um número
 *
 * `stroke-dasharray` precisa do comprimento REAL para o traço sumir por
 * inteiro e reaparecer do começo. Cada ícone tem o seu, e um ícone tem várias
 * formas com comprimentos diferentes. Com um número fixo, o ícone curto
 * terminaria de desenhar antes do longo e alguns apareceriam pelo fim.
 *
 * O caminho "certo" seria `pathLength="1"`, que normaliza tudo para 1 — mas
 * ele é atributo de SVG, não propriedade de CSS, e teria de ser posto em cada
 * `<path>` de dentro do ícone, que quem monta é o `react-icons`.
 *
 * ## Uma medida por forma, uma vez só
 *
 * `data-traco` marca o que já foi medido: `getTotalLength()` força o navegador
 * a calcular geometria, e refazer isso a cada render de um menu com ~35 ícones
 * seria trabalho para nada.
 *
 * O `MutationObserver` existe porque o menu MUDA depois de montado: os
 * submenus de Campanhas e de FlowBuilder abrem e fecham, e itens aparecem
 * conforme a permissão do usuário. Sem ele, o que nasce depois ficaria sem
 * medida — e sem animação, que é o defeito difícil de notar (o ícone
 * simplesmente não reage, e parece que a animação "às vezes não funciona").
 *
 * Observa só `childList`: mexer no `style` das formas não dispara o observador,
 * então não há laço.
 */
const useComprimentoDosTracos = (ref) => {
  React.useLayoutEffect(() => {
    const no = ref.current;
    if (!no) return undefined;

    const medir = () => {
      no.querySelectorAll(".MuiListItemIcon-root svg > *").forEach((forma) => {
        if (forma.dataset.traco) return;
        // `getTotalLength` é do SVGGeometryElement. Em navegador antigo ele só
        // existe no <path>; sem ele a forma fica sem `--traco` e aparece
        // inteira, que é o estado certo.
        if (typeof forma.getTotalLength !== "function") return;

        let comprimento = 0;
        try {
          comprimento = forma.getTotalLength();
        } catch (e) {
          return;
        }
        if (!comprimento) return;

        forma.dataset.traco = "1";
        forma.style.setProperty("--traco", comprimento.toFixed(1));
      });
    };

    medir();

    const observador = new MutationObserver(medir);
    observador.observe(no, { childList: true, subtree: true });
    return () => observador.disconnect();
  }, [ref]);
};


// Com o menu recolhido o rótulo some (regra em layout/index.js), então o ícone
// fica sozinho. O tooltip devolve o nome. Um contexto evita passar a prop por
// todos os ~18 pontos onde ListItemLink é usado.
const MenuRecolhidoContext = React.createContext(false);

// Rotas que a empresa escondeu em Configurações › Menu (Settings
// `menuItensOcultos`). Vale para todos os usuários dela; só tira do menu — a
// tela continua abrindo por link direto.
const MenuOcultoContext = React.createContext(new Set());

function ListItemLink(props) {
  const { icon, primary, to, className, exact, subitem } = props;
  const classes = useStyles();
  const location = useLocation();
  const recolhido = useContext(MenuRecolhidoContext);
  const ocultos = useContext(MenuOcultoContext);
  // `exact` existe por causa de /campaigns × /campaigns-config: por prefixo os
  // dois acenderiam juntos.
  const isActive =
    to === "/" || exact
      ? location.pathname === to
      : location.pathname.startsWith(to);

  const renderLink = React.useMemo(
    () =>
      React.forwardRef((itemProps, ref) => (
        <RouterLink to={to} ref={ref} {...itemProps} />
      )),
    [to]
  );

  const item = (
    <ListItem
      button
      dense
      component={renderLink}
      className={`${classes.listItem}${subitem && !recolhido ? ` ${classes.subitem}` : ""}${className ? ` ${className}` : ""}`}
      selected={isActive}
      aria-label={primary}
    >
      {icon ? <ListItemIcon>{icon}</ListItemIcon> : null}
      <ListItemText primary={primary} />
    </ListItem>
  );

  if (ocultos.has(to)) return null;

  return (
    <li>
      {recolhido ? (
        <Tooltip title={primary} placement="right">
          {item}
        </Tooltip>
      ) : (
        item
      )}
    </li>
  );
}

const reducer = (state, action) => {
  if (action.type === "LOAD_CHATS") {
    const chats = action.payload;
    const newChats = [];

    if (isArray(chats)) {
      chats.forEach((chat) => {
        const chatIndex = state.findIndex((u) => u.id === chat.id);
        if (chatIndex !== -1) {
          state[chatIndex] = chat;
        } else {
          newChats.push(chat);
        }
      });
    }

    return [...state, ...newChats];
  }

  if (action.type === "UPDATE_CHATS") {
    const chat = action.payload;
    const chatIndex = state.findIndex((u) => u.id === chat.id);

    if (chatIndex !== -1) {
      state[chatIndex] = chat;
      return [...state];
    } else {
      return [chat, ...state];
    }
  }

  if (action.type === "DELETE_CHAT") {
    const chatId = action.payload;

    const chatIndex = state.findIndex((u) => u.id === chatId);
    if (chatIndex !== -1) {
      state.splice(chatIndex, 1);
    }
    return [...state];
  }

  if (action.type === "RESET") {
    return [];
  }

  if (action.type === "CHANGE_CHAT") {
    const changedChats = state.map((chat) => {
      if (chat.id === action.payload.chat.id) {
        return action.payload.chat;
      }
      return chat;
    });
    return changedChats;
  }
};

/*
 * Que rotas pertencem a cada grupo. É por aqui que o grupo da tela ATUAL abre
 * sozinho — quem chega por link direto em /reports não pode cair num menu com
 * Indicadores fechado e o item ativo invisível.
 */
// As rotas de cada grupo vêm de helpers/itensDoMenu (ROTAS_DO_GRUPO), a mesma
// lista que Configurações › Menu usa para a empresa esconder o que não usa.

/*
 * Grupos que nascem FECHADOS. Atendimento, Loja e Indicadores são o dia a
 * dia; Marketing e Administração se tocam uma vez. Com os 34 itens abertos o
 * menu não cabe numa tela de 1080p sem rolar, e rolar o menu para achar
 * "Atendimentos" é o problema que esta organização existe para resolver.
 */
const FECHADOS_POR_PADRAO = ["marketing", "administracao"];

const CHAVE_DOS_GRUPOS = "menuGruposAbertos";

const lerGruposAbertos = () => {
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE_DOS_GRUPOS) || "{}");
    return salvo && typeof salvo === "object" ? salvo : {};
  } catch (e) {
    return {};
  }
};

const guardarGrupoAberto = (id, aberto) => {
  try {
    localStorage.setItem(
      CHAVE_DOS_GRUPOS,
      JSON.stringify({ ...lerGruposAbertos(), [id]: aberto })
    );
  } catch (e) {
    // Sem localStorage (janela privada) o menu só não lembra a escolha.
  }
};

const rotaAtiva = (pathname, rotas) =>
  rotas.some((r) => (r === "/" ? pathname === "/" : pathname.startsWith(r)));

/**
 * Um grupo do menu: cabeçalho clicável + itens.
 *
 * Aberto se a pessoa abriu (lembrado no navegador), fechado se fechou; sem
 * escolha, vale o padrão do grupo. E o grupo da tela ATUAL fica sempre aberto
 * enquanto ela estiver aberta — fechá-lo esconderia o item ativo, que é a
 * única coisa no menu dizendo onde você está.
 *
 * Com o menu RECOLHIDO os cabeçalhos somem e todos os itens aparecem: não há
 * rótulo para clicar, e um ícone escondido atrás de um grupo fechado não tem
 * como ser encontrado.
 */
function Grupo({ id, titulo, rotas, collapsed, children }) {
  const classes = useStyles();
  const theme = useTheme();
  // Uma cor por grupo, da paleta do tema (App.js). O item ATIVO continua
  // roxo: a regra `.Mui-selected` do listItem vence esta variável.
  const corDoGrupo = { "--cor-do-grupo": theme.palette.iconesDoMenu?.[id] };
  const location = useLocation();
  const [escolha, setEscolha] = useState(() => lerGruposAbertos()[id]);

  const contemAtiva = rotaAtiva(location.pathname, rotas);
  const aberto =
    contemAtiva ||
    (escolha === undefined ? !FECHADOS_POR_PADRAO.includes(id) : Boolean(escolha));

  const ocultos = useContext(MenuOcultoContext);
  const alternar = (e) => {
    // O `onClick={drawerClose}` do menu inteiro fecharia a gaveta no celular
    // ao abrir um grupo — e a pessoa nem veria os itens que acabou de pedir.
    e.stopPropagation();
    if (contemAtiva && aberto) return;
    setEscolha(!aberto);
    guardarGrupoAberto(id, !aberto);
  };

  // Nada do grupo sobrou no menu desta empresa: some o cabeçalho também.
  if (todasOcultas(rotas, ocultos)) return null;

  if (collapsed) {
    return (
      <>
        <Divider className={classes.fioDoGrupo} />
        <div style={corDoGrupo}>{children}</div>
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        className={classes.grupo}
        onClick={alternar}
        aria-expanded={aberto}
        aria-controls={`grupo-${id}`}
      >
        <span>{titulo}</span>
        {aberto ? <LuChevronDown /> : <LuChevronRight />}
      </button>
      <Collapse in={aberto} timeout="auto" unmountOnExit>
        <List component="div" disablePadding id={`grupo-${id}`} style={corDoGrupo}>
          {children}
        </List>
      </Collapse>
    </>
  );
}

/**
 * Um item com filhos (Campanhas, Fluxos). Abre sozinho quando um filho é a
 * tela atual. Com o menu recolhido os filhos aparecem direto, pelo mesmo
 * motivo do Grupo.
 */
function Submenu({ id, icon, primary, rotas, collapsed, children }) {
  const classes = useStyles();
  const location = useLocation();
  const contemAtiva = rotaAtiva(location.pathname, rotas);
  const [aberto, setAberto] = useState(contemAtiva);
  const ocultos = useContext(MenuOcultoContext);

  if (todasOcultas(rotas, ocultos)) return null;
  if (collapsed) return <>{children}</>;

  return (
    <>
      <ListItem
        button
        dense
        className={classes.listItem}
        onClick={(e) => {
          e.stopPropagation();
          setAberto((v) => !v);
        }}
        aria-expanded={aberto || contemAtiva}
        aria-controls={`submenu-${id}`}
      >
        <ListItemIcon>{icon}</ListItemIcon>
        <ListItemText primary={primary} />
        {aberto || contemAtiva ? <LuChevronUp /> : <LuChevronDown />}
      </ListItem>
      <Collapse in={aberto || contemAtiva} timeout="auto" unmountOnExit>
        <List component="div" disablePadding id={`submenu-${id}`}>
          {children}
        </List>
      </Collapse>
    </>
  );
}

const MainListItems = (props) => {
  const classes = useStyles();
  const menuRef = React.useRef(null);
  useComprimentoDosTracos(menuRef);
  const { drawerClose, collapsed } = props;
  const { whatsApps } = useContext(WhatsAppsContext);
  const { user, handleLogout } = useContext(AuthContext);
  const [connectionWarning, setConnectionWarning] = useState(false);
  /*
   * O menu não consulta mais o plano da empresa (2026-08-17). Campanhas,
   * Kanban, Integrações e API externa apareciam conforme `plan.useX`, e o
   * plano deixou de existir como conceito aqui — toda empresa vê tudo. Quem
   * limita o que cada PESSOA vê continua sendo o perfil (admin x atendente).
   */
  const [invisible, setInvisible] = useState(true);
  const [pageNumber, setPageNumber] = useState(1);
  const [searchParam] = useState("");
  const [chats, dispatch] = useReducer(reducer, []);

  const socketManager = useContext(SocketContext);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
 

  useEffect(() => {
    dispatch({ type: "RESET" });
    setPageNumber(1);
  }, [searchParam]);

  useEffect(() => {
    const delayDebounceFn = setTimeout(() => {
      fetchChats();
    }, 500);
    return () => clearTimeout(delayDebounceFn);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParam, pageNumber]);

  useEffect(() => {
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);

    socket.on(`company-${companyId}-chat`, (data) => {
      if (data.action === "new-message") {
        dispatch({ type: "CHANGE_CHAT", payload: data });
      }
      if (data.action === "update") {
        dispatch({ type: "CHANGE_CHAT", payload: data });
      }
    });
    return () => {
      socket.disconnect();
    };
  }, [socketManager]);

  /*
   * O contador de tarefas VENCIDAS no item Tarefas — o que fica depois que a
   * faixa de aviso saiu da tela. Vem do servidor (`GET /tasks/resumo`, a
   * mesma régua de "minhas" e "vencidas" da aba), relido a cada mudança de
   * tarefa pelo socket e de 5 em 5 minutos, porque uma tarefa vira vencida
   * com o relógio, sem evento nenhum.
   */
  const [tarefasVencidas, setTarefasVencidas] = useState(0);
  /*
   * O que a empresa escondeu em Configurações › Menu. Lido de GET /settings
   * (aberto a qualquer usuário logado) e atualizado pelo socket de settings,
   * para o menu mudar na hora em que o admin salva, sem F5. Falha de leitura
   * mostra o menu inteiro: esconder tela por erro de rede seria pior.
   */
  const [menuOculto, setMenuOculto] = useState(() => new Set());
  useEffect(() => {
    let vivo = true;
    api
      .get("/settings")
      .then(({ data }) => {
        if (!vivo || !Array.isArray(data)) return;
        const linha = data.find((st) => st.key === CHAVE_MENU_OCULTO);
        setMenuOculto(lerMenuOculto(linha?.value));
      })
      .catch(() => {});
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);
    const aoMudar = (data) => {
      if (data?.setting?.key === CHAVE_MENU_OCULTO) {
        setMenuOculto(lerMenuOculto(data.setting.value));
      }
    };
    socket.on(`company-${companyId}-settings`, aoMudar);
    return () => {
      vivo = false;
      socket.off(`company-${companyId}-settings`, aoMudar);
    };
  }, [socketManager]);

  useEffect(() => {
    let vivo = true;
    const ler = () =>
      api
        .get("/tasks/resumo")
        .then(({ data }) => vivo && setTarefasVencidas(Number(data?.vencidas) || 0))
        .catch(() => {});
    ler();
    const relogio = setInterval(ler, 5 * 60 * 1000);
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);
    const aoMudar = () => ler();
    // `taskDue` também: é o instante em que a tarefa passa a contar.
    socket.on(`company-${companyId}-task`, aoMudar);
    socket.on(`company-${companyId}-taskDue`, aoMudar);
    return () => {
      vivo = false;
      clearInterval(relogio);
      socket.off(`company-${companyId}-task`, aoMudar);
      socket.off(`company-${companyId}-taskDue`, aoMudar);
    };
  }, [socketManager]);

  useEffect(() => {
    let unreadsCount = 0;
    if (chats.length > 0) {
      for (let chat of chats) {
        for (let chatUser of chat.users) {
          if (chatUser.userId === user.id) {
            unreadsCount += chatUser.unreads;
          }
        }
      }
    }
    if (unreadsCount > 0) {
      setInvisible(false);
    } else {
      setInvisible(true);
    }
  }, [chats, user.id]);

  useEffect(() => {
    const delayDebounceFn = setTimeout(() => {
      if (whatsApps.length > 0) {
        const offlineWhats = whatsApps.filter((whats) => {
          return (
            whats.status === "qrcode" ||
            whats.status === "PAIRING" ||
            whats.status === "DISCONNECTED" ||
            whats.status === "TIMEOUT" ||
            whats.status === "OPENING"
          );
        });
        if (offlineWhats.length > 0) {
          setConnectionWarning(true);
        } else {
          setConnectionWarning(false);
        }
      }
    }, 2000);
    return () => clearTimeout(delayDebounceFn);
  }, [whatsApps]);

  const fetchChats = async () => {
    try {
      const { data } = await api.get("/chats/", {
        params: { searchParam, pageNumber },
      });
      dispatch({ type: "LOAD_CHATS", payload: data.records });
    } catch (err) {
      toastError(err);
    }
  };

  const handleClickLogout = () => {
    //handleCloseMenu();
    handleLogout();
  };

  return (
    <MenuRecolhidoContext.Provider value={!!collapsed}>
    <MenuOcultoContext.Provider value={menuOculto}>
    <div ref={menuRef} className={classes.menuWrapper} onClick={drawerClose}>
      {/*
        ATENDIMENTO — o dia a dia de quem atende. É o primeiro grupo porque é
        o que abre o painel de manhã; e é o único que TODO perfil vê inteiro.
      */}
      <Grupo id="atendimento" titulo="Atendimento" rotas={ROTAS_DO_GRUPO.atendimento} collapsed={collapsed}>
        <ListItemLink
          to="/tickets"
          primary={i18n.t("mainDrawer.listItems.tickets")}
          icon={<LuMessagesSquare />}
        />
        <ListItemLink to="/kanban" primary="Kanban" icon={<LuKanbanSquare />} />
        <ListItemLink
          to="/contacts"
          primary={i18n.t("mainDrawer.listItems.contacts")}
          icon={<LuContact />}
        />
        <ListItemLink
          to="/schedules"
          primary={i18n.t("mainDrawer.listItems.schedules")}
          icon={<LuClock />}
        />
        <ListItemLink
          to="/quick-messages"
          primary={i18n.t("mainDrawer.listItems.quickMessages")}
          icon={<LuZap />}
        />
        <ListItemLink
          to="/todolist"
          primary={i18n.t("mainDrawer.listItems.tasks")}
          icon={
            <Badge
              badgeContent={tarefasVencidas}
              color="error"
              max={99}
              overlap="rectangular"
            >
              <LuClipboardCheck />
            </Badge>
          }
        />
        {/* Metas: todos veem — o vendedor recebe só a própria linha do servidor. */}
        <ListItemLink to="/metas" primary="Metas" icon={<LuTarget />} />
        <ListItemLink
          to="/tags"
          primary={i18n.t("mainDrawer.listItems.tags")}
          icon={<LuTag />}
        />
        <ListItemLink
          to="/chats"
          primary={i18n.t("mainDrawer.listItems.chats")}
          icon={
            <Badge color="secondary" variant="dot" invisible={invisible}>
              <LuMessageCircle />
            </Badge>
          }
        />
      </Grupo>

      {/*
        LOJA — o ERP: a O.S., a prateleira e o dinheiro da loja. "Caixa" e não
        "Financeiro": o outro rótulo era a cobrança da ASSINATURA do CRM, e a
        rota /financeiro continua existindo — reabri-la com o nome antigo
        traria a confusão de volta.
      */}
      <Grupo id="loja" titulo="Loja" rotas={ROTAS_DO_GRUPO.loja} collapsed={collapsed}>
        <ListItemLink to="/service-orders" primary="Ordens de Serviço" icon={<LuWrench />} />
        <ListItemLink to="/products" primary="Estoque" icon={<LuPackage />} />
        <ListItemLink to="/purchases" primary="Compras" icon={<LuTruck />} />
        <ListItemLink to="/pdv" primary="PDV" icon={<LuReceipt />} />
        <ListItemLink to="/aparelhos-usados" primary="Aparelhos" icon={<LuSmartphoneCharging />} />
        <ListItemLink to="/entregas" primary="Entregas" icon={<LuBike />} />
        <ListItemLink to="/finance" primary="Caixa" icon={<LuWallet />} />
        {/* Admin: é quanto a loja paga a cada técnico. O backend recusa os demais. */}
        <Can
          role={user.profile}
          perform="dashboard:view"
          yes={() => (
            <ListItemLink to="/comissoes-tecnicos" primary="Comissão dos técnicos" icon={<LuCoins />} />
          )}
        />
        {/* Admin, pela mesma régua do Dashboard: mostra o que foi cobrado de
            TODOS os clientes e decide quanto a loja gasta com isso. O backend
            recusa quem não é admin; isto só evita desenhar um item que sempre
            erraria. */}
        <Can
          role={user.profile}
          perform="dashboard:view"
          yes={() => (
            <ListItemLink to="/cobrancas" primary="Cobranças" icon={<LuReceipt />} />
          )}
        />
        <Can
          role={user.profile}
          perform="dashboard:view"
          yes={() => (
            <ListItemLink to="/notas-fiscais" primary="Notas fiscais" icon={<LuFileCheck />} />
          )}
        />
      </Grupo>

      {/*
        INDICADORES — só admin (`dashboard:view`): todas estas telas cruzam o
        atendimento da empresa inteira, que é exatamente o que a aba Equipe
        esconde de quem não é admin. O backend recusa igual, com 403.
      */}
      <Can
        role={user.profile}
        perform="dashboard:view"
        yes={() => (
          <Grupo id="indicadores" titulo="Indicadores" rotas={ROTAS_DO_GRUPO.indicadores} collapsed={collapsed}>
            {/* Relatórios primeiro (Fábio, 09/10/2026): é a tela que responde
                "como foi a semana" — funil, agendamento, campanha. O Dashboard
                é o painel de contagem do dia. */}
            <ListItemLink to="/reports" primary="Relatórios" icon={<LuBarChart3 />} />
            <ListItemLink to="/" primary="Dashboard" icon={<LuLayoutDashboard />} />
            <ListItemLink to="/painel" primary="Ao vivo" icon={<LuActivity />} />
            <ListItemLink to="/vendedores" primary="Vendedores" icon={<LuUserCheck />} />
            {/* Fechamentos do mês: a primeira entrada do card na coluna de
                fechamento, com valor — sobrevive ao card mudar de funil (26/10/2026). */}
            {/* Orçamentos enviados pelo Kanban e o retorno de cada um (23/11/2026). */}
            <ListItemLink to="/orcamentos" primary="Orçamentos" icon={<LuFileClock />} />
            <ListItemLink to="/fechamentos" primary="Fechamentos" icon={<LuCheckCircle />} />
            <ListItemLink to="/margin" primary="Margem" icon={<LuTrendingUp />} />
            <ListItemLink to="/dre" primary="DRE" icon={<LuGauge />} />
          </Grupo>
        )}
      />

      <Can
        role={user.profile}
        perform="drawer-admin-items:view"
        yes={() => (
          <>
            {/*
              MARKETING — tudo que MANDA mensagem em massa ou traz lead:
              campanha, funil, roleta, anúncio, origem, SMS. Quem monta isto é
              quem monta automação, não quem atende.
            */}
            <Grupo id="marketing" titulo="Marketing" rotas={ROTAS_DO_GRUPO.marketing} collapsed={collapsed}>
              <Submenu
                id="campanhas"
                icon={<LuSend />}
                primary={i18n.t("mainDrawer.listItems.campaigns")}
                rotas={["/campaigns", "/contact-lists", "/campaigns-config"]}
                collapsed={collapsed}
              >
                <ListItemLink to="/campaigns" exact primary="Listagem" icon={<LuList />} subitem />
                <ListItemLink to="/contact-lists" primary="Listas de Contatos" icon={<LuUsers />} subitem />
                <ListItemLink to="/campaigns-config" primary="Configurações" icon={<LuSettings />} subitem />
              </Submenu>
              <ListItemLink to="/funnels" primary="Funis de mensagem" icon={<LuListOrdered />} />
              <ListItemLink to="/roulettes" primary="Roleta premiada" icon={<LuDices />} />
              <ListItemLink to="/meta-ads" primary="Anúncios (Meta)" icon={<LuTrendingUp />} />
              <ListItemLink to="/lead-origins" primary="Origem dos leads" icon={<LuMegaphone />} />
              <ListItemLink to="/sms" primary="SMS" icon={<LuSmartphone />} />
            </Grupo>

            {/*
              ADMINISTRAÇÃO — o que se configura uma vez: conexão, template,
              usuário, fila, fluxo, integração, API, configurações.
            */}
            <Grupo id="administracao" titulo={i18n.t("mainDrawer.listItems.administration")} rotas={ROTAS_DO_GRUPO.administracao} collapsed={collapsed}>
              <ListItemLink
                to="/connections"
                primary={i18n.t("mainDrawer.listItems.connections")}
                icon={
                  <Badge badgeContent={connectionWarning ? "!" : 0} color="error">
                    <LuArrowLeftRight />
                  </Badge>
                }
              />
              {/* Logo abaixo de Conexões porque o template é da conta que a
                  conexão liga — e é aqui, não no modal de envio, que "criei e
                  não apareceu" tem resposta. */}
              <ListItemLink to="/templates" primary="Templates" icon={<LuFileText />} />
              <ListItemLink to="/users" primary={i18n.t("mainDrawer.listItems.users")} icon={<LuUser />} />
              {/* Filas & Chatbot e Fluxos saíram do menu em 02/12/2026 (pedido
                  do Fabio): as rotas continuam existindo, só não são oferecidas. */}
              <ListItemLink
                to="/queue-integration"
                primary={i18n.t("mainDrawer.listItems.queueIntegration")}
                icon={<LuShare2 />}
              />
              <ListItemLink to="/messages-api" primary={i18n.t("mainDrawer.listItems.messagesAPI")} icon={<LuCode />} />
              <ListItemLink to="/settings" primary={i18n.t("mainDrawer.listItems.settings")} icon={<LuSettings />} />
              {/* Comunicados do sistema: nascem e são aprovados SÓ na Empresa 1. */}
              {(user.super || (Number(user.companyId) === 1 && user.profile === "admin")) && (
                <ListItemLink to="/announcements" primary="Comunicados" icon={<LuSparkles />} />
              )}
              {/* Agendas do Google: a conta é compartilhada entre os clientes, e
                  só o super-admin atribui a agenda de cada empresa. A aba
                  Agendamentos de cada empresa mostra só a agenda dela. */}
              {(user.super || (Number(user.companyId) === 1 && user.profile === "admin")) && (
                <ListItemLink to="/agendas-google" primary="Agendas do Google" icon={<LuCalendarCheck />} />
              )}
            </Grupo>

            {!collapsed && (
              <React.Fragment>
                <Divider />
                <Typography style={{ fontSize: "12px", padding: "10px", textAlign: "right", fontWeight: "bold" }}>
                  8.0.1
                </Typography>
              </React.Fragment>
            )}
          </>
        )}
      />
    </div>
    </MenuOcultoContext.Provider>
    </MenuRecolhidoContext.Provider>
  );
};

export default MainListItems;
