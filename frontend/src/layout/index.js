import React, { useState, useContext, useEffect } from "react";
import clsx from "clsx";
import moment from "moment";
import {
  makeStyles,
  Drawer,
  AppBar,
  Toolbar,
  List,
  Typography,
  Divider,
  MenuItem,
  IconButton,
  Menu,
  useTheme,
  useMediaQuery,
} from "@material-ui/core";

import MenuIcon from "@material-ui/icons/Menu";
import ChevronLeftIcon from "@material-ui/icons/ChevronLeft";
import AccountCircle from "@material-ui/icons/AccountCircle";
import CachedIcon from "@material-ui/icons/Cached";

import MainListItems from "./MainListItems";
import Wordmark from "../components/Wordmark";
import NotificationsPopOver from "../components/NotificationsPopOver";
import NotificationsVolume from "../components/NotificationsVolume";
import TicketAssignedAlert from "../components/TicketAssignedAlert";
import TrocaDeSenhaObrigatoria from "../components/TrocaDeSenhaObrigatoria";
import ComunicadosDoSistema from "../components/SystemAnnouncement";
import VisitaBanner from "../components/VisitaBanner";
import UserModal from "../components/UserModal";
import { AuthContext } from "../context/Auth/AuthContext";
import BackdropLoading from "../components/BackdropLoading";
import { i18n } from "../translate/i18n";
import AnnouncementsPopover from "../components/AnnouncementsPopover";
import BirthdaysPopover from "../components/BirthdaysPopover";
import AvisoSemResposta from "../components/AvisoSemResposta";

import { SocketContext } from "../context/Socket/SocketContext";
import ChatPopover from "../pages/Chat/ChatPopover";


import ColorModeContext from "../layout/themeContext";
import Brightness4Icon from '@material-ui/icons/Brightness4';
import Brightness7Icon from '@material-ui/icons/Brightness7';
import LanguageControl from "../components/LanguageControl";
import { LanguageOutlined } from "@material-ui/icons";
import BusinessIcon from "@material-ui/icons/Business";
import { useHistory } from "react-router-dom";

const drawerWidth = 240;

const useStyles = makeStyles((theme) => ({
  root: {
    display: "flex",
    height: "100vh",
    // No celular o `100vh` conta a barra de endereço do navegador, que
    // aparece e some: o desconto fixo de 56px deixava uma faixa vazia embaixo
    // quando ela some. `100dvh` acompanha a altura visível de verdade; o
    // navegador que não conhece a unidade fica com a regra antiga.
    [theme.breakpoints.down("sm")]: {
      fallbacks: [{ height: "calc(100vh - 56px)" }],
      height: "100dvh",
    },
    backgroundColor: theme.palette.fancyBackground,
    // O override que existia aqui pintava TODO botão `outlined` de roxo sólido
    // com texto branco, deixando ação primária e secundária idênticas. Era o que
    // fazia telas como Contatos virarem uma fileira de botões roxos iguais.
    // A distinção agora vem do tema (App.js), como deve ser.
    '& .MuiTab-textColorPrimary.Mui-selected': {
      // Antes era a string 'Primary', que não é cor CSS válida — o navegador
      // descartava e a aba seguia sem destaque. O branco do modo escuro também
      // saiu: a primária agora tem versão própria nos dois modos.
      color: theme.palette.primary.main,
    }
  },
  avatar: {
    width: "100%",
  },
  toolbar: {
    paddingRight: 24,
    color: theme.palette.chromeText,
    background: theme.palette.barraSuperior,
    // Fio no lugar da sombra: sombra sob uma barra clara suja o creme.
    borderBottom: `1px solid ${theme.palette.chromeBorder}`,
    boxShadow: "none",
    // Os ícones herdam a tinta da barra em vez de branco fixo.
    "& .MuiIconButton-root": {
      color: theme.palette.chromeTextMuted,
    },
    "& .MuiIconButton-root:hover": {
      color: theme.palette.chromeText,
      backgroundColor: theme.palette.type === "light"
        ? "rgba(0,0,0,0.04)"
        : "rgba(255,255,255,0.08)",
    },
    "& .MuiSvgIcon-root": {
      fontSize: 21,
    },
    // No celular são oito ícones na barra: com o padding padrão (12px) o
    // último passava da tela e a página inteira ganhava rolagem lateral.
    [theme.breakpoints.down("xs")]: {
      paddingLeft: 4,
      paddingRight: 4,
      "& .MuiIconButton-root": {
        padding: 7,
      },
      "& .MuiIconButton-edgeStart": {
        marginRight: 4,
      },
    },
  },
  toolbarIcon: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "0 8px 0 16px",
    minHeight: "56px",
    // Mesma superfície da sidebar: o cabeçalho deixa de ser um bloco à parte.
    background: theme.palette.barraSuperior,
    borderBottom: `1px solid ${theme.palette.chromeBorder}`,
    "& .MuiIconButton-root": {
      color: theme.palette.chromeTextMuted,
    },
    [theme.breakpoints.down("sm")]: {
      height: "56px"
    }
  },
  appBar: {
    // A AppBar carrega o fundo primário por padrão. Sem isto, sobra uma faixa
    // roxa nas bordas onde o Toolbar não cobre.
    background: theme.palette.barraSuperior,
    color: theme.palette.chromeText,
    zIndex: theme.zIndex.drawer + 1,
    transition: theme.transitions.create(["width", "margin"], {
      easing: theme.transitions.easing.sharp,
      duration: theme.transitions.duration.leavingScreen,
    }),
  },
  appBarShift: {
    marginLeft: drawerWidth,
    width: `calc(100% - ${drawerWidth}px)`,
    transition: theme.transitions.create(["width", "margin"], {
      easing: theme.transitions.easing.sharp,
      duration: theme.transitions.duration.enteringScreen,
    }),
    [theme.breakpoints.down("xs")]: {
      display: "none"
    }
  },
  menuButton: {
    marginRight: 36,
  },
  menuButtonHidden: {
    display: "none",
  },
  title: {
    flexGrow: 1,
    fontSize: 13,
    fontWeight: 400,
    // A saudação é contexto, não manchete: recua para o cinza e deixa o
    // primeiro plano para a marca e as ações.
    color: theme.palette.chromeTextMuted,
    "& b": {
      fontWeight: 600,
      color: theme.palette.chromeText,
    },
  },
  drawerPaper: {
    position: "relative",
    whiteSpace: "nowrap",
    width: drawerWidth,
    transition: theme.transitions.create("width", {
      easing: theme.transitions.easing.sharp,
      duration: theme.transitions.duration.enteringScreen,
    }),
    // Largura cheia só no CELULAR (< 600px), onde o menu é "temporary" e abre
    // por cima da tela. Era `down("sm")` (< 960px): no tablet o menu é
    // "permanent" e, com 100%, empurrava a página inteira para fora.
    [theme.breakpoints.down("xs")]: {
      width: "100%"
    },
    // Era o creme do modo claro cravado: no escuro sobrava um fio claro
    // separando duas superfícies escuras.
    borderRight: `1px solid ${theme.palette.chromeBorder}`,
    backgroundColor: theme.palette.barraSuperior,
    boxShadow: "none",
    ...theme.scrollbarStylesSoft
  },
  drawerPaperClose: {
    overflowX: "hidden",
    transition: theme.transitions.create("width", {
      easing: theme.transitions.easing.sharp,
      duration: theme.transitions.duration.leavingScreen,
    }),
    // Recolhido, o texto some de verdade. Antes ele continuava lá e só era
    // CORTADO pela largura de 72px — sobrava a primeira letra de cada item
    // ("D", "A", "K"...), que lia como defeito.
    "& .MuiListItemText-root": {
      display: "none",
    },
    // Sem o rótulo, o ícone assume a linha inteira e fica centralizado.
    "& .MuiListItemIcon-root": {
      minWidth: 0,
      width: "100%",
      justifyContent: "center",
    },
    // O subtítulo "Administração" também some — sozinho ele não orienta nada.
    "& .MuiListSubheader-root": {
      display: "none",
    },
    width: theme.spacing(7),
    [theme.breakpoints.up("sm")]: {
      width: theme.spacing(9),
    },
    [theme.breakpoints.down("xs")]: {
      width: "100%"
    }
  },
  appBarSpacer: {
    minHeight: "48px",
  },
  content: {
    flex: 1,
    overflow: "auto",

  },
  container: {
    paddingTop: theme.spacing(4),
    paddingBottom: theme.spacing(4),
  },
  paper: {
    padding: theme.spacing(2),
    display: "flex",
    overflow: "auto",
    flexDirection: "column"
  },
  containerWithScroll: {
    flex: 1,
    padding: theme.spacing(1),
    overflowY: "auto",
    ...theme.scrollbarStyles,
  },
  NotificationsPopOver: {
    // color: theme.barraSuperior.secondary.main,
  },
}));

const LoggedInLayout = ({ children, themeToggle }) => {
  const classes = useStyles();
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [anchorEl, setAnchorEl] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const { handleLogout, loading } = useContext(AuthContext);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerVariant, setDrawerVariant] = useState("permanent");
  // const [dueDate, setDueDate] = useState("");
  const { user } = useContext(AuthContext);
  const history = useHistory();

  const theme = useTheme();
  // No celular a barra tinha nove ícones e a saudação: os menos usados
  // (idioma, empresas, tema, atualizar) passam para o menu do usuário.
  const celular = useMediaQuery(theme.breakpoints.down("xs"));
  const { colorMode } = useContext(ColorModeContext);
  const [volume, setVolume] = useState(localStorage.getItem("volume") || 1);

  // Languages
  const [anchorElLanguage, setAnchorElLanguage] = useState(null);
  const [menuLanguageOpen, setMenuLanguageOpen] = useState(false);


  //################### CODIGOS DE TESTE #########################################
  // useEffect(() => {
  //   navigator.getBattery().then((battery) => {
  //     console.log(`Battery Charging: ${battery.charging}`);
  //     console.log(`Battery Level: ${battery.level * 100}%`);
  //     console.log(`Charging Time: ${battery.chargingTime}`);
  //     console.log(`Discharging Time: ${battery.dischargingTime}`);
  //   })
  // }, []);

  // useEffect(() => {
  //   const geoLocation = navigator.geolocation

  //   geoLocation.getCurrentPosition((position) => {
  //     let lat = position.coords.latitude;
  //     let long = position.coords.longitude;

  //     console.log('latitude: ', lat)
  //     console.log('longitude: ', long)
  //   })
  // }, []);

  // useEffect(() => {
  //   const nucleos = window.navigator.hardwareConcurrency;

  //   console.log('Nucleos: ', nucleos)
  // }, []);

  // useEffect(() => {
  //   console.log('userAgent', navigator.userAgent)
  //   if (
  //     navigator.userAgent.match(/Android/i)
  //     || navigator.userAgent.match(/webOS/i)
  //     || navigator.userAgent.match(/iPhone/i)
  //     || navigator.userAgent.match(/iPad/i)
  //     || navigator.userAgent.match(/iPod/i)
  //     || navigator.userAgent.match(/BlackBerry/i)
  //     || navigator.userAgent.match(/Windows Phone/i)
  //   ) {
  //     console.log('é mobile ', true) //celular
  //   }
  //   else {
  //     console.log('não é mobile: ', false) //nao é celular
  //   }
  // }, []);
  //##############################################################################

  const socketManager = useContext(SocketContext);

  useEffect(() => {
    if (document.body.offsetWidth > 1200) {
      setDrawerOpen(true);
    }
  }, []);

  useEffect(() => {
    if (document.body.offsetWidth < 600) {
      setDrawerVariant("temporary");
    } else {
      setDrawerVariant("permanent");
    }
  }, [drawerOpen]);

  useEffect(() => {
    const companyId = localStorage.getItem("companyId");

    const socket = socketManager.getSocket(companyId);

    // Login em outro dispositivo NÃO derruba esta sessão: o mesmo usuário
    // pode ficar logado em vários aparelhos ao mesmo tempo.

    socket.emit("userStatus");
    const interval = setInterval(() => {
      socket.emit("userStatus");
    }, 1000 * 60 * 5);

    return () => {
      socket.disconnect();
      clearInterval(interval);
    };
  }, [socketManager]);

  const handleMenu = (event) => {
    setAnchorEl(event.currentTarget);
    setMenuOpen(true);
  };

  const handlemenuLanguage = ( event ) => {
    setAnchorElLanguage(event.currentTarget);
    setMenuLanguageOpen( true );
  }

  const handleCloseMenu = () => {
    setAnchorEl(null);
    setMenuOpen(false);
  };

  const handleCloseMenuLanguage = (  ) => {
    setAnchorElLanguage(null);
    setMenuLanguageOpen(false);
  }

  const handleOpenUserModal = () => {
    setUserModalOpen(true);
    handleCloseMenu();
  };

  const handleClickLogout = () => {
    handleCloseMenu();
    handleLogout();
  };

  const drawerClose = () => {
    if (document.body.offsetWidth < 600) {
      setDrawerOpen(false);
    }
  };

  const handleRefreshPage = () => {
    window.location.reload(false);
  }

  const handleMenuItemClick = () => {
    const { innerWidth: width } = window;
    if (width <= 600) {
      setDrawerOpen(false);
    }
  };

  const toggleColorMode = () => {
    colorMode.toggleColorMode();
  }

  if (loading) {
    return <BackdropLoading />;
  }

  return (
    <div className={classes.root}>
      <Drawer
        variant={drawerVariant}
        className={drawerOpen ? classes.drawerPaper : classes.drawerPaperClose}
        classes={{
          paper: clsx(
            classes.drawerPaper,
            !drawerOpen && classes.drawerPaperClose
          ),
        }}
        open={drawerOpen}
      >
        <div className={classes.toolbarIcon}>
          <Wordmark compact={!drawerOpen} />
          <IconButton
            onClick={() => setDrawerOpen(!drawerOpen)}
            aria-label="Recolher menu"
          >
            <ChevronLeftIcon />
          </IconButton>
        </div>
        <Divider />
        <List className={classes.containerWithScroll}>
          <MainListItems drawerClose={drawerClose} collapsed={!drawerOpen} />
        </List>
        <Divider />
      </Drawer>
      <UserModal
        open={userModalOpen}
        onClose={() => setUserModalOpen(false)}
        userId={user?.id}
      />
      <AppBar
        position="absolute"
        className={clsx(classes.appBar, drawerOpen && classes.appBarShift)}
        color="primary"
      >
        <Toolbar variant="dense" className={classes.toolbar}>
          <IconButton
            edge="start"
            variant="contained"
            aria-label="open drawer"
            onClick={() => setDrawerOpen(!drawerOpen)}
            className={clsx(
              classes.menuButton,
              drawerOpen && classes.menuButtonHidden
            )}
          >
            <MenuIcon />
          </IconButton>

          <Typography
            component="h2"
            variant="h6"
            color="inherit"
            noWrap
            className={classes.title}
          >
            {/* O "(ativo até dd/mm/aaaa)" saiu em 2026-08-17: o vencimento
                deixou de existir como regra, e uma data na barra que não
                significa mais nada só gera pergunta de cliente. */}
            {!celular && (
              <>
                {i18n.t("mainDrawer.appBar.greeting.hello")} <b>{user.name}</b>, {i18n.t("mainDrawer.appBar.greeting.welcome")} <b>{user?.company?.name}</b>!
              </>
            )}
          </Typography>
          
          <div style={celular ? { display: "none" } : undefined}>
            {/* O onClick estava no ícone SVG, não no botão: o teclado focava o
                botão e o Enter não disparava nada. E o aria-label dizia
                "account of current user" — copiado do menu de usuário. */}
            <IconButton
              edge="start"
              aria-label="Escolher idioma"
              aria-controls="menu-appbar-language"
              aria-haspopup="true"
              onClick={handlemenuLanguage}
            >
              <LanguageOutlined />
            </IconButton>
            <Menu
              id="menu-appbar-language"
              anchorEl={anchorElLanguage}
              getContentAnchorEl={null}
              anchorOrigin={{
                vertical: "bottom",
                horizontal: "right",
              }}
              transformOrigin={{
                vertical: "top",
                horizontal: "right",
              }}
              open={menuLanguageOpen}
              onClose={handleCloseMenuLanguage}
            >
              <MenuItem>
                <LanguageControl />
              </MenuItem>
            </Menu>
          </div>          

          {/* Atalho do administrador para Configurações → Empresas. Só para o
              super da empresa 1 (Destaque-se ADMIN): nas outras empresas a aba
              nem existe, e o botão seria um link morto. */}
          {!celular && user.super && Number(user.companyId) === 1 && (
            <IconButton
              aria-label="Gerenciar empresas"
              title="Gerenciar empresas"
              color="inherit"
              onClick={() => history.push("/settings?tab=companies")}
            >
              <BusinessIcon />
            </IconButton>
          )}

          {!celular && (
            <IconButton aria-label="Alternar modo claro e escuro" edge="start" onClick={toggleColorMode}>
              {theme.mode === 'dark' ? <Brightness7Icon /> : <Brightness4Icon />}
            </IconButton>
          )}

          <NotificationsVolume
            setVolume={setVolume}
            volume={volume}
          />

          {!celular && (
            <IconButton
              onClick={handleRefreshPage}
              aria-label={i18n.t("mainDrawer.appBar.refresh")}
              color="inherit"
            >
              <CachedIcon />
            </IconButton>
          )}

          {user.id && <AvisoSemResposta volume={volume} />}

          {user.id && <BirthdaysPopover />}

          {user.id && <NotificationsPopOver volume={volume} />}

          {user.id && <AnnouncementsPopover />}

          <ChatPopover />

          <div>
            <IconButton
              aria-label="account of current user"
              aria-controls="menu-appbar"
              aria-haspopup="true"
              onClick={handleMenu}
              variant="contained"
            >
              <AccountCircle />
            </IconButton>
            <Menu
              id="menu-appbar"
              anchorEl={anchorEl}
              getContentAnchorEl={null}
              anchorOrigin={{
                vertical: "bottom",
                horizontal: "right",
              }}
              transformOrigin={{
                vertical: "top",
                horizontal: "right",
              }}
              open={menuOpen}
              onClose={handleCloseMenu}
            >
              {celular && (
                <MenuItem disabled style={{ opacity: 1, fontSize: 13 }}>
                  {user.name} · {user?.company?.name}
                </MenuItem>
              )}
              <MenuItem onClick={handleOpenUserModal}>
                {i18n.t("mainDrawer.appBar.user.profile")}
              </MenuItem>
              {celular && (
                <MenuItem
                  onClick={() => {
                    handleCloseMenu();
                    handlemenuLanguage({ currentTarget: anchorEl });
                  }}
                >
                  Idioma
                </MenuItem>
              )}
              {celular && (
                <MenuItem
                  onClick={() => {
                    handleCloseMenu();
                    toggleColorMode();
                  }}
                >
                  {theme.mode === "dark" ? "Modo claro" : "Modo escuro"}
                </MenuItem>
              )}
              {celular && user.super && Number(user.companyId) === 1 && (
                <MenuItem
                  onClick={() => {
                    handleCloseMenu();
                    history.push("/settings?tab=companies");
                  }}
                >
                  Gerenciar empresas
                </MenuItem>
              )}
              {celular && (
                <MenuItem onClick={handleRefreshPage}>
                  {i18n.t("mainDrawer.appBar.refresh")}
                </MenuItem>
              )}
              <MenuItem onClick={handleClickLogout}>
                {i18n.t("mainDrawer.appBar.user.logout")}
              </MenuItem>
            </Menu>
          </div>
        </Toolbar>
      </AppBar>
      {/* Fora do <main>: é um Snackbar (Portal), e o lugar na árvore não
          muda onde ele aparece — mas dentro do conteúdo ele seria
          desmontado a cada troca de tela, junto do Suspense. */}
      {user.id && <TicketAssignedAlert volume={volume} />}
      {user.id && <ComunicadosDoSistema />}
      {/* Primeiro acesso da empresa: troca obrigatória da senha padrão. */}
      {user.id && <TrocaDeSenhaObrigatoria />}

      <main className={classes.content}>
        <div className={classes.appBarSpacer} />

        {children ? children : null}
      </main>
      <VisitaBanner />
    </div>
  );
};

export default LoggedInLayout;
