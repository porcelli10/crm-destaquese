import React, { useContext, useEffect, useReducer, useState } from "react";
import { Link as RouterLink, useHistory, useLocation } from "react-router-dom";

import ListItem from "@material-ui/core/ListItem";
import ListItemIcon from "@material-ui/core/ListItemIcon";
import ListItemText from "@material-ui/core/ListItemText";
import ListSubheader from "@material-ui/core/ListSubheader";
import Divider from "@material-ui/core/Divider";
import { Badge, Collapse, List, Tooltip } from "@material-ui/core";
import ExpandLessIcon from "@material-ui/icons/ExpandLess";
import ExpandMoreIcon from "@material-ui/icons/ExpandMore";

import DashboardOutlinedIcon from "@material-ui/icons/DashboardOutlined";
import AssessmentOutlinedIcon from "@material-ui/icons/AssessmentOutlined";
import TrendingUpOutlinedIcon from "@material-ui/icons/TrendingUpOutlined";
import SmsOutlinedIcon from "@material-ui/icons/SmsOutlined";
import QuestionAnswerOutlinedIcon from "@material-ui/icons/QuestionAnswerOutlined";
import ViewColumnOutlinedIcon from "@material-ui/icons/ViewColumnOutlined";
import SupervisorAccountOutlinedIcon from "@material-ui/icons/SupervisorAccountOutlined";
import FlashOnOutlinedIcon from "@material-ui/icons/FlashOnOutlined";
import AssignmentTurnedInOutlinedIcon from "@material-ui/icons/AssignmentTurnedInOutlined";
import ContactsOutlinedIcon from "@material-ui/icons/ContactsOutlined";
import ScheduleOutlinedIcon from "@material-ui/icons/ScheduleOutlined";
import LocalOfferOutlinedIcon from "@material-ui/icons/LocalOfferOutlined";
import ForumOutlinedIcon from "@material-ui/icons/ForumOutlined";
import BuildOutlinedIcon from "@material-ui/icons/BuildOutlined";
import Inventory2OutlinedIcon from "@material-ui/icons/Inbox";
import LocalShippingOutlinedIcon from "@material-ui/icons/LocalShippingOutlined";
import AccountBalanceWalletOutlinedIcon from "@material-ui/icons/AccountBalanceWalletOutlined";
// ReceiptOutlined e nao RequestQuoteOutlined: aquele so existe no MUI v5, e
// este projeto e v4 — a mesma armadilha ja anotada com o SmartToy.
import ReceiptOutlinedIcon from "@material-ui/icons/ReceiptOutlined";
import SendOutlinedIcon from "@material-ui/icons/SendOutlined";
import ListAltOutlinedIcon from "@material-ui/icons/ListAltOutlined";
import GroupOutlinedIcon from "@material-ui/icons/GroupOutlined";
import SettingsOutlinedIcon from "@material-ui/icons/SettingsOutlined";
import AccountTreeOutlinedIcon from "@material-ui/icons/AccountTreeOutlined";
import AnnouncementOutlinedIcon from "@material-ui/icons/AnnouncementOutlined";
import CasinoOutlinedIcon from "@material-ui/icons/CasinoOutlined";
import ChatBubbleOutlineOutlinedIcon from "@material-ui/icons/ChatBubbleOutlineOutlined";
import DeviceHubOutlinedIcon from "@material-ui/icons/DeviceHubOutlined";
import SyncAltOutlinedIcon from "@material-ui/icons/SyncAltOutlined";
import FolderOutlinedIcon from "@material-ui/icons/FolderOutlined";
import LayersOutlinedIcon from "@material-ui/icons/LayersOutlined";
import PersonOutlineOutlinedIcon from "@material-ui/icons/PersonOutlineOutlined";
import CodeOutlinedIcon from "@material-ui/icons/CodeOutlined";
import AttachMoneyOutlinedIcon from "@material-ui/icons/AttachMoneyOutlined";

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
      transition: "transform 0.15s ease",
    },
    /*
     * `@media (hover: hover)` porque no celular não existe passar o mouse: sem
     * a guarda, o toque aplica o estado e ele fica GRUDADO até o toque
     * seguinte — o ícone ficaria maior e torto no meio do menu.
     *
     * `prefers-reduced-motion` não precisa de guarda aqui: o `index.css` já
     * derruba a duração de toda transição, com `!important`.
     */
    "@media (hover: hover)": {
      "& .MuiListItem-root:hover .MuiListItemIcon-root svg": {
        transform: "translateX(2px) scale(1.1)",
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
}));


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
    <div className={classes.menuWrapper} onClick={drawerClose}>
      <Can
        role={user.profile}
        perform="dashboard:view"
        yes={() => (
          <ListItemLink
            to="/"
            primary="Dashboard"
            icon={<DashboardOutlinedIcon />}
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
            icon={<SupervisorAccountOutlinedIcon />}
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
            icon={<AssessmentOutlinedIcon />}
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
            icon={<TrendingUpOutlinedIcon />}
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
            icon={<AssessmentOutlinedIcon />}
          />
        )}
      />

      <ListItemLink
        to="/tickets"
        primary={i18n.t("mainDrawer.listItems.tickets")}
        icon={<QuestionAnswerOutlinedIcon />}
      />

      <ListItemLink
        to="/kanban"
        primary="Kanban"
        icon={<ViewColumnOutlinedIcon />}
      />

      <ListItemLink
        to="/quick-messages"
        primary={i18n.t("mainDrawer.listItems.quickMessages")}
        icon={<FlashOnOutlinedIcon />}
      />

      <ListItemLink
        to="/todolist"
        primary={i18n.t("mainDrawer.listItems.tasks")}
        icon={<AssignmentTurnedInOutlinedIcon />}
      />

      <ListItemLink
        to="/service-orders"
        primary="Ordens de Serviço"
        icon={<BuildOutlinedIcon />}
      />

      <ListItemLink
        to="/products"
        primary="Estoque"
        icon={<Inventory2OutlinedIcon />}
      />

      <ListItemLink
        to="/purchases"
        primary="Compras"
        icon={<LocalShippingOutlinedIcon />}
      />

      {/*
        "Caixa" e nao "Financeiro": ja existe um item com esse nome na
        Administracao, que e a cobranca da ASSINATURA do CRM. Dois rotulos
        iguais no mesmo menu apontando para dinheiros diferentes e a confusao
        mais cara que essa tela poderia causar.
      */}
      <ListItemLink
        to="/finance"
        primary="Caixa"
        icon={<AccountBalanceWalletOutlinedIcon />}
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
            icon={<ReceiptOutlinedIcon />}
          />
        )}
      />

      <ListItemLink
        to="/contacts"
        primary={i18n.t("mainDrawer.listItems.contacts")}
        icon={<ContactsOutlinedIcon />}
      />

      <ListItemLink
        to="/schedules"
        primary={i18n.t("mainDrawer.listItems.schedules")}
        icon={<ScheduleOutlinedIcon />}
      />

      <ListItemLink
        to="/tags"
        primary={i18n.t("mainDrawer.listItems.tags")}
        icon={<LocalOfferOutlinedIcon />}
      />

      <ListItemLink
        to="/chats"
        primary={i18n.t("mainDrawer.listItems.chats")}
        icon={
          <Badge color="secondary" variant="dot" invisible={invisible}>
            <ForumOutlinedIcon />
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
                  <ListItemIcon><SendOutlinedIcon /></ListItemIcon>
                  <ListItemText primary={i18n.t("mainDrawer.listItems.campaigns")} />
                  {openCampaignSubmenu ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                </ListItem>
                <Collapse style={{ paddingLeft: 15 }} in={openCampaignSubmenu} timeout="auto" unmountOnExit>
                  <List component="div" disablePadding>
                    <ListItem onClick={() => history.push("/campaigns")} button>
                      <ListItemIcon><ListAltOutlinedIcon /></ListItemIcon>
                      <ListItemText primary="Listagem" />
                    </ListItem>
                    <ListItem onClick={() => history.push("/contact-lists")} button>
                      <ListItemIcon><GroupOutlinedIcon /></ListItemIcon>
                      <ListItemText primary="Listas de Contatos" />
                    </ListItem>
                    <ListItem onClick={() => history.push("/campaigns-config")} button>
                      <ListItemIcon><SettingsOutlinedIcon /></ListItemIcon>
                      <ListItemText primary="Configurações" />
                    </ListItem>
                  </List>
                </Collapse>

                <ListItem button onClick={() => setOpenFlowsSubmenu((prev) => !prev)}>
                  <ListItemIcon><AccountTreeOutlinedIcon /></ListItemIcon>
                  <ListItemText primary={i18n.t("mainDrawer.listItems.flows")} />
                  {openFlowsSubmenu ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                </ListItem>
                <Collapse style={{ paddingLeft: 15 }} in={openFlowsSubmenu} timeout="auto" unmountOnExit>
                  <List component="div" disablePadding>
                    <ListItem onClick={() => history.push("/phrase-lists")} button>
                      <ListItemIcon><AnnouncementOutlinedIcon /></ListItemIcon>
                      <ListItemText primary="Campanha" />
                    </ListItem>
                    <ListItem onClick={() => history.push("/flowbuilders")} button>
                      <ListItemIcon><ChatBubbleOutlineOutlinedIcon /></ListItemIcon>
                      <ListItemText primary="Conversa" />
                    </ListItem>
                  </List>
                </Collapse>
            </>

            <ListItemLink
              to="/queue-integration"
              primary={i18n.t("mainDrawer.listItems.queueIntegration")}
              icon={<DeviceHubOutlinedIcon />}
            />

            {/* Conta de anúncios da Meta. Fica na Administração, junto das
                outras integrações: é configuração, não operação do dia. */}
            <ListItemLink
              to="/meta-ads"
              primary="Anúncios (Meta)"
              icon={<TrendingUpOutlinedIcon />}
            />
            {/* De onde os leads vêm quando NÃO é a Meta que conta: a frase que
                a landing page do cliente planta no link do WhatsApp. Fica ao
                lado de Anúncios porque responde a mesma pergunta — a diferença
                é só quem entrega a resposta. */}
            <ListItemLink
              to="/lead-origins"
              primary="Origem dos leads"
              icon={<AnnouncementOutlinedIcon />}
            />
            {/* A roleta premiada do balcão: o QR code, os prêmios e os cupons a
                validar. Fica na Administração e não no dia a dia porque montar
                campanha é coisa de configurar uma vez — quem valida cupom no
                balcão chega pela aba Cupons, e é o único uso frequente. */}
            <ListItemLink
              to="/roulettes"
              primary="Roleta premiada"
              icon={<CasinoOutlinedIcon />}
            />
            {/* Créditos de SMS, extrato e descadastros. Fica na Administração
                pelo mesmo motivo dos Anúncios: é contratação e controle, não
                operação do dia — quem dispara usa a tela de Campanhas. */}
            <ListItemLink
              to="/sms"
              primary="SMS"
              icon={<SmsOutlinedIcon />}
            />
            <ListItemLink
              to="/connections"
              primary={i18n.t("mainDrawer.listItems.connections")}
              icon={
                <Badge badgeContent={connectionWarning ? "!" : 0} color="error">
                  <SyncAltOutlinedIcon />
                </Badge>
              }
            />
            <ListItemLink
              to="/files"
              primary={i18n.t("mainDrawer.listItems.files")}
              icon={<FolderOutlinedIcon />}
            />
            <ListItemLink
              to="/queues"
              primary={i18n.t("mainDrawer.listItems.queues")}
              icon={<LayersOutlinedIcon />}
            />
            <ListItemLink
              to="/users"
              primary={i18n.t("mainDrawer.listItems.users")}
              icon={<PersonOutlineOutlinedIcon />}
            />
            <ListItemLink
              to="/messages-api"
              primary={i18n.t("mainDrawer.listItems.messagesAPI")}
              icon={<CodeOutlinedIcon />}
            />
            <ListItemLink
              to="/financeiro"
              primary={i18n.t("mainDrawer.listItems.financeiro")}
              icon={<AttachMoneyOutlinedIcon />}
            />
            <ListItemLink
              to="/settings"
              primary={i18n.t("mainDrawer.listItems.settings")}
              icon={<SettingsOutlinedIcon />}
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
