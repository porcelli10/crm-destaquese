import React, { useContext, useEffect, useReducer, useState } from "react";
import { Link as RouterLink, useHistory, useLocation } from "react-router-dom";

import ListItem from "@material-ui/core/ListItem";
import ListItemIcon from "@material-ui/core/ListItemIcon";
import ListItemText from "@material-ui/core/ListItemText";
import ListSubheader from "@material-ui/core/ListSubheader";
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
  LuChevronUp,
  LuClipboardCheck,
  LuClock,
  LuCode,
  LuContact,
  LuDices,
  LuFileText,
  LuFolder,
  LuKanbanSquare,
  LuLayers,
  LuLayoutDashboard,
  LuList,
  LuMegaphone,
  LuMessageCircle,
  LuMessageSquare,
  LuMessagesSquare,
  LuPackage,
  LuReceipt,
  LuSend,
  LuSettings,
  LuShare2,
  LuSmartphone,
  LuListOrdered,
  LuTag,
  LuTrendingUp,
  LuTruck,
  LuUser,
  LuUsers,
  LuWallet,
  LuWorkflow,
  LuWrench,
  LuZap
} from "react-icons/lu";

import { i18n } from "../translate/i18n";
import { WhatsAppsContext } from "../context/WhatsApp/WhatsAppsContext";
import { AuthContext } from "../context/Auth/AuthContext";
import { Can } from "../components/Can";
import { SocketContext } from "../context/Socket/SocketContext";
import { isArray } from "lodash";
import api from "../services/api";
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
   * Sete itens do menu não passam pelo `ListItemLink` compartilhado — os
   * submenus de Campanhas (Campanhas, Listas, Configurações) e de FlowBuilder
   * (Fluxos, Listas de frases), mais os dois cabeçalhos que abrem e fecham.
   * Eles montam o `ListItem` na mão e não recebem `classes.listItem`.
   *
   * Pendurada lá, a animação valeria em ~18 itens e faltaria em 7 — e menu
   * onde metade dos ícones reage lê como defeito, não como estilo. O
   * `menuWrapper` embrulha o menu inteiro, então a regra alcança os dois
   * caminhos de uma vez e continua alcançando o próximo item que alguém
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
      color: theme.palette.tintaSuave,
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
      color: theme.palette.tintaSuave,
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

function ListItemLink(props) {
  const { icon, primary, to, className } = props;
  const classes = useStyles();
  const location = useLocation();
  const recolhido = useContext(MenuRecolhidoContext);
  const isActive = to === "/" ? location.pathname === "/" : location.pathname.startsWith(to);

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
      className={`${classes.listItem}${className ? ` ${className}` : ""}`}
      selected={isActive}
      aria-label={primary}
    >
      {icon ? <ListItemIcon>{icon}</ListItemIcon> : null}
      <ListItemText primary={primary} />
    </ListItem>
  );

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

const MainListItems = (props) => {
  const classes = useStyles();
  const theme = useTheme();
  const menuRef = React.useRef(null);
  useComprimentoDosTracos(menuRef);
  const { drawerClose, collapsed } = props;
  const { whatsApps } = useContext(WhatsAppsContext);
  const { user, handleLogout } = useContext(AuthContext);
  const [connectionWarning, setConnectionWarning] = useState(false);
  const [openCampaignSubmenu, setOpenCampaignSubmenu] = useState(false);
  /*
   * O menu não consulta mais o plano da empresa (2026-08-17). Campanhas,
   * Kanban, Integrações e API externa apareciam conforme `plan.useX`, e o
   * plano deixou de existir como conceito aqui — toda empresa vê tudo. Quem
   * limita o que cada PESSOA vê continua sendo o perfil (admin x atendente).
   */
  const history = useHistory();

  const [invisible, setInvisible] = useState(true);
  const [pageNumber, setPageNumber] = useState(1);
  const [searchParam] = useState("");
  const [chats, dispatch] = useReducer(reducer, []);

  const [openFlowsSubmenu, setOpenFlowsSubmenu] = useState(false);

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
    <div ref={menuRef} className={classes.menuWrapper} onClick={drawerClose}>
      <Can
        role={user.profile}
        perform="dashboard:view"
        yes={() => (
          <ListItemLink
            to="/"
            primary="Dashboard"
            icon={<LuLayoutDashboard />}
          />
        )}
      />

      {/* Mesma permissão do Dashboard, e pela mesma razão: o painel mostra o
          atendimento de TODO MUNDO. Para quem não é admin isso é exatamente o
          que a aba Equipe esconde — o interruptor "Mostrar todos" já é
          `tickets-manager:showall`, que só o admin tem. O backend recusa
          igual, com 403. */}
      <Can
        role={user.profile}
        perform="dashboard:view"
        yes={() => (
          <ListItemLink
            to="/painel"
            primary="Ao vivo"
            icon={<LuActivity />}
          />
        )}
      />

      {/* Mesma permissão do Dashboard: o relatório cruza o atendimento da
          empresa inteira, e o backend recusa quem não é admin. */}
      <Can
        role={user.profile}
        perform="dashboard:view"
        yes={() => (
          <ListItemLink
            to="/reports"
            primary="Relatórios"
            icon={<LuBarChart3 />}
          />
        )}
      />

      {/* Custo de peca nao e numero para a equipe toda ver: mesma regua do
          Dashboard e dos Relatorios. */}
      <Can
        role={user.profile}
        perform="dashboard:view"
        yes={() => (
          <ListItemLink
            to="/margin"
            primary="Margem"
            icon={<LuTrendingUp />}
          />
        )}
      />

      <Can
        role={user.profile}
        perform="dashboard:view"
        yes={() => (
          <ListItemLink
            to="/dre"
            primary="DRE"
            icon={<LuBarChart3 />}
          />
        )}
      />

      <ListItemLink
        to="/tickets"
        primary={i18n.t("mainDrawer.listItems.tickets")}
        icon={<LuMessagesSquare />}
      />

      <ListItemLink
        to="/kanban"
        primary="Kanban"
        icon={<LuKanbanSquare />}
      />

      <ListItemLink
        to="/quick-messages"
        primary={i18n.t("mainDrawer.listItems.quickMessages")}
        icon={<LuZap />}
      />

      <ListItemLink
        to="/todolist"
        primary={i18n.t("mainDrawer.listItems.tasks")}
        icon={<LuClipboardCheck />}
      />

      <ListItemLink
        to="/service-orders"
        primary="Ordens de Serviço"
        icon={<LuWrench />}
      />

      <ListItemLink
        to="/products"
        primary="Estoque"
        icon={<LuPackage />}
      />

      <ListItemLink
        to="/purchases"
        primary="Compras"
        icon={<LuTruck />}
      />

      {/*
        "Caixa" e nao "Financeiro", e o nome FICA mesmo depois de o item
        Financeiro sair do menu (2026-09-03).

        Ele nasceu assim porque havia dois rotulos iguais apontando para
        dinheiros diferentes: este e o caixa da LOJA, e o outro era a cobranca
        da ASSINATURA do CRM. A colisao acabou, a razao nao: "Caixa" descreve o
        que a tela e, e a rota /financeiro continua existindo — quem a
        reabrisse no menu com o nome antigo traria a confusao de volta.
      */}
      <ListItemLink
        to="/finance"
        primary="Caixa"
        icon={<LuWallet />}
      />

      {/*
        Logo abaixo do Caixa, porque é a mesma conversa: o Caixa diz o que a
        loja tem a receber, e Cobranças é o que o CRM faz sozinho a respeito.

        Admin, pela mesma régua do Dashboard, dos Relatórios e do Ao vivo: a
        tela mostra o que foi cobrado de TODOS os clientes e decide quanto a
        loja gasta com isso. O backend recusa quem não é admin em todas as
        rotas dela — isto aqui só evita desenhar um item que sempre erraria.
      */}
      <Can
        role={user.profile}
        perform="dashboard:view"
        yes={() => (
          <ListItemLink
            to="/cobrancas"
            primary="Cobranças"
            icon={<LuReceipt />}
          />
        )}
      />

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

      <Can
        role={user.profile}
        perform="drawer-admin-items:view"
        yes={() => (
          <>
            <Divider />
            <ListSubheader
              hidden={collapsed}
              style={{
                position: "relative",
                fontSize: "10px",
                fontWeight: 700,
                letterSpacing: "1.2px",
                textTransform: "uppercase",
                color: theme.palette.tintaFraca,
                textAlign: "left",
                paddingLeft: 16,
                marginTop: 4,
                marginBottom: 2,
              }}
              color="inherit">
              {i18n.t("mainDrawer.listItems.administration")}
            </ListSubheader>
			
            <>
                <ListItem
                  button
                  onClick={() => setOpenCampaignSubmenu((prev) => !prev)}
                >
                  <ListItemIcon><LuSend /></ListItemIcon>
                  <ListItemText primary={i18n.t("mainDrawer.listItems.campaigns")} />
                  {openCampaignSubmenu ? <LuChevronUp /> : <LuChevronDown />}
                </ListItem>
                <Collapse style={{ paddingLeft: 15 }} in={openCampaignSubmenu} timeout="auto" unmountOnExit>
                  <List component="div" disablePadding>
                    <ListItem onClick={() => history.push("/campaigns")} button>
                      <ListItemIcon><LuList /></ListItemIcon>
                      <ListItemText primary="Listagem" />
                    </ListItem>
                    <ListItem onClick={() => history.push("/contact-lists")} button>
                      <ListItemIcon><LuUsers /></ListItemIcon>
                      <ListItemText primary="Listas de Contatos" />
                    </ListItem>
                    <ListItem onClick={() => history.push("/campaigns-config")} button>
                      <ListItemIcon><LuSettings /></ListItemIcon>
                      <ListItemText primary="Configurações" />
                    </ListItem>
                  </List>
                </Collapse>

                <ListItem button onClick={() => setOpenFlowsSubmenu((prev) => !prev)}>
                  <ListItemIcon><LuWorkflow /></ListItemIcon>
                  <ListItemText primary={i18n.t("mainDrawer.listItems.flows")} />
                  {openFlowsSubmenu ? <LuChevronUp /> : <LuChevronDown />}
                </ListItem>
                <Collapse style={{ paddingLeft: 15 }} in={openFlowsSubmenu} timeout="auto" unmountOnExit>
                  <List component="div" disablePadding>
                    <ListItem onClick={() => history.push("/phrase-lists")} button>
                      <ListItemIcon><LuMegaphone /></ListItemIcon>
                      <ListItemText primary="Campanha" />
                    </ListItem>
                    <ListItem onClick={() => history.push("/flowbuilders")} button>
                      <ListItemIcon><LuMessageSquare /></ListItemIcon>
                      <ListItemText primary="Conversa" />
                    </ListItem>
                  </List>
                </Collapse>
            </>

            <ListItemLink
              to="/queue-integration"
              primary={i18n.t("mainDrawer.listItems.queueIntegration")}
              icon={<LuShare2 />}
            />

            {/* Conta de anúncios da Meta. Fica na Administração, junto das
                outras integrações: é configuração, não operação do dia. */}
            <ListItemLink
              to="/meta-ads"
              primary="Anúncios (Meta)"
              icon={<LuTrendingUp />}
            />
            {/* De onde os leads vêm quando NÃO é a Meta que conta: a frase que
                a landing page do cliente planta no link do WhatsApp. Fica ao
                lado de Anúncios porque responde a mesma pergunta — a diferença
                é só quem entrega a resposta. */}
            <ListItemLink
              to="/lead-origins"
              primary="Origem dos leads"
              icon={<LuMegaphone />}
            />
            {/* A roleta premiada do balcão: o QR code, os prêmios e os cupons a
                validar. Fica na Administração e não no dia a dia porque montar
                campanha é coisa de configurar uma vez — quem valida cupom no
                balcão chega pela aba Cupons, e é o único uso frequente. */}
            <ListItemLink
              to="/roulettes"
              primary="Roleta premiada"
              icon={<LuDices />}
            />
            {/* Créditos de SMS, extrato e descadastros. Fica na Administração
                pelo mesmo motivo dos Anúncios: é contratação e controle, não
                operação do dia — quem dispara usa a tela de Campanhas. */}
            <ListItemLink
              to="/sms"
              primary="SMS"
              icon={<LuSmartphone />}
            />
            {/* Funis de mensagem. Fica na Administração, ao lado das outras
                configurações que MANDAM mensagem: quem monta funil é quem
                monta automação, e não quem atende. */}
            <ListItemLink
              to="/funnels"
              primary="Funis de mensagem"
              icon={<LuListOrdered />}
            />
            <ListItemLink
              to="/connections"
              primary={i18n.t("mainDrawer.listItems.connections")}
              icon={
                <Badge badgeContent={connectionWarning ? "!" : 0} color="error">
                  <LuArrowLeftRight />
                </Badge>
              }
            />
            {/* Os modelos de mensagem da conta do WhatsApp: criar, sincronizar
                e ver o que a Meta aprovou ou reprovou. Logo abaixo de Conexões
                porque o template é da conta que a conexão liga — e é aqui, não
                no modal de envio, que "criei e não apareceu" tem resposta. */}
            <ListItemLink
              to="/templates"
              primary="Templates"
              icon={<LuFileText />}
            />
            <ListItemLink
              to="/files"
              primary={i18n.t("mainDrawer.listItems.files")}
              icon={<LuFolder />}
            />
            <ListItemLink
              to="/queues"
              primary={i18n.t("mainDrawer.listItems.queues")}
              icon={<LuLayers />}
            />
            <ListItemLink
              to="/users"
              primary={i18n.t("mainDrawer.listItems.users")}
              icon={<LuUser />}
            />
            <ListItemLink
              to="/messages-api"
              primary={i18n.t("mainDrawer.listItems.messagesAPI")}
              icon={<LuCode />}
            />
            <ListItemLink
              to="/settings"
              primary={i18n.t("mainDrawer.listItems.settings")}
              icon={<LuSettings />}
            />
			
			
            {!collapsed && <React.Fragment>
              <Divider />
              {/* 
              // IMAGEM NO MENU
              <Hidden only={['sm', 'xs']}>
                <img style={{ width: "100%", padding: "10px" }} src={logo} alt="image" />            
              </Hidden> 
              */}
              <Typography style={{ fontSize: "12px", padding: "10px", textAlign: "right", fontWeight: "bold" }}>
                8.0.1
              </Typography>
            </React.Fragment>
            }
			
          </>
        )}
      />
    </div>
    </MenuRecolhidoContext.Provider>
  );
};

export default MainListItems;
