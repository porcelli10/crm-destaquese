import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useHistory } from "react-router-dom";

import { makeStyles } from "@material-ui/core/styles";
import FilterListIcon from "@material-ui/icons/FilterList";
import UnfoldLessIcon from "@material-ui/icons/UnfoldLess";
import UnfoldMoreIcon from "@material-ui/icons/UnfoldMore";
import IconButton from "@material-ui/core/IconButton";
import Tooltip from "@material-ui/core/Tooltip";
import Paper from "@material-ui/core/Paper";
import SearchIcon from "@material-ui/icons/Search";
import InputBase from "@material-ui/core/InputBase";
import Tabs from "@material-ui/core/Tabs";
import Tab from "@material-ui/core/Tab";
import Badge from "@material-ui/core/Badge";
import Chip from "@material-ui/core/Chip";
import clsx from "clsx";
import MoveToInboxIcon from "@material-ui/icons/MoveToInbox";
import CheckBoxIcon from "@material-ui/icons/CheckBox";
import GroupIcon from "@material-ui/icons/Group";

import FormControlLabel from "@material-ui/core/FormControlLabel";
import Switch from "@material-ui/core/Switch";

import NewTicketModal from "../NewTicketModal";
import SendTemplateModal from "../SendTemplateModal";
import TicketsList from "../TicketsListCustom";
import TabPanel from "../TabPanel";

import api from "../../services/api";
import { i18n } from "../../translate/i18n";
import { AuthContext } from "../../context/Auth/AuthContext";
import { TicketsContext } from "../../context/Tickets/TicketsContext";
import { Can, check } from "../Can";
import { Button } from "@material-ui/core";
import { TagsFilter } from "../TagsFilter";
import { UsersFilter } from "../UsersFilter";
import { JanelaFilter } from "../JanelaFilter";
import { ConnectionsFilter } from "../ConnectionsFilter";
import { WhatsAppsContext } from "../../context/WhatsApp/WhatsAppsContext";
import { escolhaDeAtendenteLigada } from "../../hooks/useEscolhaDeAtendente";

// Celular em pé OU tela baixa (celular deitado, 844x390): nos dois a altura
// é que falta. Deitado, a regra só por largura deixava cabeçalho, abas e os
// quatro filtros ocupando a tela inteira, sem nenhum atendimento visível.
const COMPACTO = "@media (max-width:599.95px), (max-height:500px)";

const useStyles = makeStyles(theme => ({
	ticketsWrapper: {
		position: "relative",
		display: "flex",
		height: "100%",
		flexDirection: "column",
		overflow: "hidden",
		borderTopRightRadius: 0,
		borderBottomRightRadius: 0,
		borderRadius:0,
	},

	avisoDaBusca: {
		padding: "6px 12px 0",
		fontSize: 11,
		lineHeight: 1.4,
		color: theme.palette.tintaSuave,
	},
	tabsHeader: {
		flex: "none",
		backgroundColor: theme.palette.tabHeaderBackground,
		// No celular o ícone em cima do rótulo dobrava a altura da aba (72px),
		// e a lista de atendimentos começava abaixo da metade da tela.
		[COMPACTO]: {
			"& .MuiTab-root": { minHeight: 44 },
			"& .MuiTab-wrapper > .MuiSvgIcon-root": { display: "none" },
		},
	},

	tabsInternal: {
		flex: "none",
		backgroundColor: theme.palette.tabHeaderBackground
	},

	// O contador das abas FixIA/Suporte/Equipe chega a 3 ou 4 dígitos. No
	// padrão do MUI ele fica meio em cima do rótulo e cobria o "IA" do FixIA;
	// aqui ele vai inteiro para a direita do texto.
	badge: {
		marginRight: 14,
		"& .MuiBadge-badge": {
			transform: "scale(1) translate(90%, -45%)",
		},
	},

	settingsIcon: {
		alignSelf: "center",
		marginLeft: "auto",
		padding: 8,
	},

	// Largura fixa de 120 cortava "Grupos" quando a coluna da lista tem 310px
	// (notebook com menu recolhido). Elas dividem a largura (fullWidth).
	tab: {
		minWidth: 0,
	},

	internalTab: {
		minWidth: 120,
		width: 120,
		padding: 5
	},

	ticketOptionsBox: {
		display: "flex",
		flexWrap: "wrap",
		gap: theme.spacing(1),
		justifyContent: "space-between",
		alignItems: "center",
		background: theme.palette.optionsBackground,
		padding: theme.spacing(1),
	},

	// "Novo" e "Template" andam juntos: sao as duas formas de comecar uma
	// conversa. Soltos na barra, o space-between empurraria um para cada canto.
	botoesDeInicio: {
		display: "flex",
		gap: theme.spacing(1),
	},

	ticketSearchLine: {
		padding: theme.spacing(1),
	},

	// Faixa própria, abaixo da barra de opções: os Autocomplete são multi e
	// crescem em altura conforme as fichas entram. Espremidos na barra junto do
	// botão e do interruptor, empurrariam os dois para fora ao segundo item.
	//
	// Lado a lado, e não empilhados: a lista de atendimentos é uma coluna alta e
	// estreita, e cada faixa a mais rouba altura de quem se quer ver.
	/*
	 * "Recolher" (2026-11-25): esconde busca, abas de cima, botões e filtros,
	 * deixando só FixIA · Suporte · Equipe e a lista. Por CSS, nunca
	 * desmontando — cada filtro guarda a própria seleção e zera ao montar, e
	 * desmontar apagaria um filtro que continua valendo na lista.
	 */
	escondido: {
		display: "none !important",
	},
	linhaDasAbasDoAtendimento: {
		display: "flex",
		alignItems: "center",
		"& > :first-child": { flex: 1, minWidth: 0 },
	},
	botaoRecolher: {
		padding: 6,
		flexShrink: 0,
	},

	faixaDeFiltros: {
		background: theme.palette.optionsBackground,
		padding: theme.spacing(0, 0, 1),
		display: "flex",
		flexWrap: "wrap",
	},

	filtro: {
		flex: "1 1 180px",
		minWidth: 0,
	},

	/*
	 * No celular os quatro seletores ocupavam meia tela antes do primeiro
	 * atendimento. Ficam atrás do botão "Filtros" — ESCONDIDOS por CSS, nunca
	 * desmontados: cada Autocomplete guarda a própria seleção e zera ao montar,
	 * e desmontá-lo apagaria um filtro que continua valendo na lista.
	 */
	filtrosRecolhidos: {
		[COMPACTO]: {
			"& $filtro": { display: "none" },
		},
	},
	botaoFiltros: {
		display: "none",
		[COMPACTO]: {
			display: "inline-flex",
		},
	},

	/*
	 * As pílulas do recorte (Todas · Não lidas · Com O.S.), na primeira linha da
	 * faixa, ocupando a largura toda para os seletores caírem na linha de baixo.
	 * Vocabulário do item ativo da sidebar e da lista: fundo tingido da marca e
	 * texto na primária para a ativa; as outras em tinta suave, sem fundo. Sem
	 * `color="primary"` do Chip, que pintaria de roxo sólido com texto branco —
	 * o roxo aqui é de estado, não de superfície.
	 */
	pilulas: {
		flex: "1 1 100%",
		display: "flex",
		gap: 6,
		padding: theme.spacing(0, 1, 0.75),
	},
	pilula: {
		height: 26,
		borderRadius: 13,
		fontSize: 12,
		fontWeight: 600,
		color: theme.palette.tintaSuave,
		backgroundColor: "transparent",
		border: `1px solid ${theme.palette.borda}`,
		"&:hover, &:focus": {
			backgroundColor: theme.palette.marcaSuave,
		},
	},
	pilulaAtiva: {
		color: theme.palette.primary.main,
		backgroundColor: theme.palette.marcaSuaveForte,
		borderColor: "transparent",
		"&:hover, &:focus": {
			backgroundColor: theme.palette.marcaSuaveForte,
		},
	},

	searchBox: {
		padding: theme.spacing(1),
		borderBottom: theme.palette.type === "light" ? "1px solid #ECE9E2" : "1px solid #2E2E3E",
		backgroundColor: theme.palette.type === "light" ? "#FFFFFF" : theme.palette.tabHeaderBackground,
	},

	serachInputWrapper: {
		flex: 1,
		backgroundColor: theme.palette.type === "light" ? "#F5F3EF" : theme.palette.total,
		display: "flex",
		borderRadius: 10,
		border: `1px solid ${theme.palette.borda}`,
		padding: "6px 4px",
		transition: "border-color 0.15s ease, box-shadow 0.15s ease",
		"&:focus-within": {
			borderColor: theme.palette.primary.main,
			boxShadow: `0 0 0 3px ${theme.palette.marcaSuaveForte}`,
		},
	},

	searchIcon: {
		color: "#8A8A93",
		marginLeft: 6,
		marginRight: 6,
		alignSelf: "center",
	},

	searchInput: {
		flex: 1,
		border: "none",
	},

	insiderTabPanel: {
		height: '100%',
		marginTop: "-72px",
		paddingTop: "72px"
	},

	insiderDoubleTabPanel: {
		display:"flex",
		flexDirection: "column",
		marginTop: "-72px",
		paddingTop: "72px",
		height: "100%"
	},

	labelContainer: {
		width: "auto",
		padding: 0
	},
	iconLabelWrapper: {
		flexDirection: "row",
		'& > *:first-child': {
			marginBottom: '3px !important',
			marginRight: 16
		}
	},
	insiderTabLabel: {
		[theme.breakpoints.down(1600)]: {
			display:'none'
		}
	},
	smallFormControl: {
		'& .MuiOutlinedInput-input': {
			padding: "12px 10px",
		},
		'& .MuiInputLabel-outlined': {
			marginTop: "-6px"
		}
	},

}));

const TicketsManagerTabs = () => {
  const classes = useStyles();
  const history = useHistory();

  const [searchParam, setSearchParam] = useState("");
  const [tab, setTab] = useState("open");
  // Cabeçalho recolhido: lembrado por navegador. Só vale na aba de
  // atendimentos abertos — é nela que mora o botão de abrir de novo.
  const [cabecalhoRecolhido, setCabecalhoRecolhido] = useState(() => {
    try {
      return localStorage.getItem("atendimentosCabecalhoRecolhido") === "1";
    } catch (e) {
      return false;
    }
  });
  const alternarCabecalho = () =>
    setCabecalhoRecolhido((v) => {
      try {
        localStorage.setItem("atendimentosCabecalhoRecolhido", v ? "0" : "1");
      } catch (e) {}
      return !v;
    });
  const recolher = cabecalhoRecolhido && tab === "open";
  const [tabOpen, setTabOpen] = useState("open");
  const [newTicketModalOpen, setNewTicketModalOpen] = useState(false);
  const [sendTemplateOpen, setSendTemplateOpen] = useState(false);
  const [showAllTickets, setShowAllTickets] = useState(false);
  /*
   * O RECORTE da lista: Todas · Não lidas · Com O.S. — uma fileira de pílulas
   * logo acima das listas, como no CRM de referência do print de 2026-09-18,
   * e um valor só, porque as pílulas são excludentes.
   *
   * "Não lidas" vale só para a aba Equipe: é ali que a conversa em andamento
   * recebe resposta do cliente e precisa ser vista. É um recorte do que já
   * está carregado, não um filtro do servidor — os não lidos sobem para o
   * topo, e por isso caem nas primeiras páginas. Fora da Equipe a pílula não
   * aparece, e trocar de aba com ela marcada volta para "Todas".
   *
   * "Com O.S." vale para todas as abas, como os outros filtros da faixa — e é
   * o servidor quem decide o que é "em andamento" (`comOs=true` na listagem),
   * a mesma régua do chip no card e do painel ao lado da conversa. Era um
   * interruptor na faixa de seletores; virou pílula a pedido do Fabio.
   */
  const [recorte, setRecorte] = useState("todas");
  const onlyUnread = recorte === "naoLidas";
  const comOs = recorte === "comOs" ? "true" : undefined;
  const searchInputRef = useRef();
  const { user } = useContext(AuthContext);
  const { currentTicket } = useContext(TicketsContext);
  const { whatsApps } = useContext(WhatsAppsContext);

  const [openCount, setOpenCount] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [supportCount, setSupportCount] = useState(0);

  /*
   * Aba Suporte.
   *
   * A tag é localizada pelo NOME, sem diferenciar maiúsculas. Não há coluna no
   * banco marcando "esta é a tag de suporte" — criar uma exigiria migration e
   * tela de configuração. Pelo nome, o admin só precisa criar a tag "Suporte"
   * na tela de Tags e a aba passa a funcionar.
   *
   * Efeito colateral a saber: se alguém renomear a tag, a aba fica vazia.
   */
  const [supportTagId, setSupportTagId] = useState(null);

  /*
   * REFERÊNCIA ESTÁVEL, e isto não é detalhe de estilo.
   *
   * Escrever o array direto no JSX — `tags={[supportTagId]}` — cria uma
   * referência NOVA a cada render. O TicketsListCustom tem `tags` e
   * `excludeTags` nas dependências do
   * efeito que dá RESET na lista — com referência sempre nova, o efeito
   * disparava a cada render, limpava a lista, provocava novo render e entrava
   * em laço. Resultado: a aba Aguardando ficava permanentemente vazia e a API
   * era chamada sem parar.
   *
   * O useMemo prende a referência ao id da tag, que só muda uma vez.
   */
  const supportTags = useMemo(
    () => (supportTagId ? [supportTagId] : undefined),
    [supportTagId]
  );

  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        const { data } = await api.get("/tags/list");
        const encontrada = (Array.isArray(data) ? data : []).find(
          (t) => t.name?.trim().toLowerCase() === "suporte"
        );
        if (ativo) setSupportTagId(encontrada?.id ?? null);
      } catch (err) {
        // Sem a tag a aba simplesmente não aparece; não vale interromper a tela.
        console.warn("nao foi possivel localizar a tag Suporte", err);
      }
    })();
    return () => {
      ativo = false;
    };
  }, []);

  const userQueueIds = user.queues.map((q) => q.id);
  const [selectedQueueIds] = useState(userQueueIds || []);
  const [selectedTags, setSelectedTags] = useState([]);
  const [selectedUsers, setSelectedUsers] = useState([]);
  const [selectedWhatsapps, setSelectedWhatsapps] = useState([]);
  // "aberta" | "acabando" | "fechada" | undefined: estado da janela de 24h.
  const [janela, setJanela] = useState(undefined);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const filtrosAtivos =
    selectedTags.length +
    selectedUsers.length +
    selectedWhatsapps.length +
    (janela ? 1 : 0);
  useEffect(() => {
    if (user.profile.toUpperCase() === "ADMIN") {
      setShowAllTickets(true);
      return;
    }
    /*
     * Loja de um computador só ("Escolher o atendente ao aceitar"): o login
     * do balcão aceita atendimentos em NOME DE OUTRAS PESSOAS. Com o recorte
     * de sempre ("os meus"), o atendimento recém-aceito sumiria da aba Equipe
     * do próprio computador que vai respondê-lo. O backend já aceita `showAll`
     * de qualquer perfil; a empresa que ligou a opção declarou que todos
     * trabalham na mesma tela.
     */
    let vivo = true;
    escolhaDeAtendenteLigada().then((ligada) => {
      if (vivo && ligada) setShowAllTickets(true);
    });
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /*
   * Aceitar um atendimento tira ele de Aguardando: se a lista ficasse parada
   * ali, o ticket recém-aceito sumiria da vista bem na hora em que a pessoa
   * vai responder. O "#open" é posto por quem aceita (o botão do card e o do
   * cabeçalho), e só por eles — selecionar um ticket manda um uuid, e por isso
   * clicar num pendente para espiar NÃO troca a aba.
   */
  useEffect(() => {
    if (currentTicket?.code === "#open") {
      setTab("open");
      setTabOpen("open");
    }
  }, [currentTicket]);

  useEffect(() => {
    if (tab === "search") {
      searchInputRef.current.focus();
    }
  }, [tab]);

  let searchTimeout;

  const handleSearch = (e) => {
    const searchedTerm = e.target.value.toLowerCase();

    clearTimeout(searchTimeout);

    if (searchedTerm === "") {
      setSearchParam(searchedTerm);
      setTab("open");
      return;
    }

    if (tab !== "search") {
      setTab("search");
    }

    searchTimeout = setTimeout(() => {
      setSearchParam(searchedTerm);
    }, 500);
  };

  // "Não lidas" só existe na Equipe: saindo dela com a pílula marcada, a lista
  // seguinte ficaria filtrada por uma pílula que não está na tela.
  const handleChangeTab = (e, newValue) => {
    setTab(newValue);
    if (onlyUnread) setRecorte("todas");
  };

  const handleChangeTabOpen = (e, newValue) => {
    setTabOpen(newValue);
    if (onlyUnread && newValue !== "open") setRecorte("todas");
  };

  const mostraNaoLidas = tab === "open" && tabOpen === "open";

  const pilulas = [
    { valor: "todas", rotulo: i18n.t("ticketsList.recorte.todas") },
    ...(mostraNaoLidas
      ? [{ valor: "naoLidas", rotulo: i18n.t("ticketsList.recorte.naoLidas") }]
      : []),
    { valor: "comOs", rotulo: i18n.t("ticketsList.recorte.comOs") },
  ];

  const applyPanelStyle = (status) => {
    if (tabOpen !== status) {
      return { width: 0, height: 0 };
    }
  };

  const handleCloseOrOpenTicket = (ticket) => {
    setNewTicketModalOpen(false);
    if (ticket !== undefined && ticket.uuid !== undefined) {
      history.push(`/tickets/${ticket.uuid}`);
    }
  };

  const handleSelectedTags = (selecteds) => {
    const tags = selecteds.map((t) => t.id);
    setSelectedTags(tags);
  };

  /*
   * O filtro de conexão só existe onde há mais de uma.
   *
   * Medido em 2026-08-21: das 16 empresas com conexão, **15 têm uma só** — a
   * Ritech é a única com duas (Varejo e Atacado, 1.323 e 1.772 atendimentos).
   * Num painel de conexão única o seletor teria uma opção que não separa nada,
   * e ainda roubaria altura da lista.
   */
  const temMaisDeUmaConexao = (whatsApps || []).length > 1;

  // Mesma régua do "Mostrar todos", e é por isso que sai do `check` e não de
  // um `profile === "admin"` escrito aqui.
  const podeFiltrarPorAtendente = check(
    user.profile,
    "tickets-manager:showall",
    user
  );

  // Guarda os IDS, como `handleSelectedTags` e `handleSelectedUsers`. O que
  // viaja para a API é este array, e um objeto aqui chegaria ao `Op.in` do
  // backend como `[{id, name}]` — filtro que nunca casa com ticket nenhum.
  const handleSelectedWhatsapps = (selecteds) => {
    setSelectedWhatsapps(selecteds.map((w) => w.id));
  };

  const handleSelectedUsers = (selecteds) => {
    const users = selecteds.map((t) => t.id);
    setSelectedUsers(users);
  };

  return (
    <Paper elevation={0} variant="outlined" className={classes.ticketsWrapper}>
      <NewTicketModal
        modalOpen={newTicketModalOpen}
        onClose={(ticket) => {
          
          handleCloseOrOpenTicket(ticket);
        }}
      />
      {/*
        * O template é o único caminho que inicia conversa com a janela de 24h
        * fechada — por isso ele fica aqui, ao lado do "Novo", e não apenas
        * dentro de um atendimento que já existe.
        */}
      <SendTemplateModal
        open={sendTemplateOpen}
        onClose={() => setSendTemplateOpen(false)}
        onSent={(resultado) => {
          // O backend cria (ou reaproveita) o atendimento e devolve o uuid.
          // Abrir a conversa é o passo seguinte de quem acabou de escrever
          // para alguém — sem isso o template sai e a tela não reage.
          if (resultado?.uuid) history.push(`/tickets/${resultado.uuid}`);
        }}
      />
      <Paper elevation={0} square className={clsx(classes.searchBox, { [classes.escondido]: recolher })}>
        <div className={classes.serachInputWrapper}>
          <SearchIcon className={classes.searchIcon} />
          <InputBase
            className={classes.searchInput}
            inputRef={searchInputRef}
            placeholder={i18n.t("tickets.search.placeholder")}
            type="search"
            onChange={handleSearch}
          />
        </div>
      </Paper>
      <Paper elevation={0} square className={clsx(classes.tabsHeader, { [classes.escondido]: recolher })}>
        <Tabs
          value={tab === "search" ? false : tab}
          onChange={handleChangeTab}
          variant="fullWidth"
          indicatorColor="primary"
          textColor="primary"
          aria-label="icon label tabs example"
        >
          <Tab
            value={"open"}
            icon={<MoveToInboxIcon />}
            label={i18n.t("tickets.tabs.open.title")}
            classes={{ root: classes.tab }}
          />
          <Tab
            value={"closed"}
            icon={<CheckBoxIcon />}
            label={i18n.t("tickets.tabs.closed.title")}
            classes={{ root: classes.tab }}
          />
          <Tab
            value={"group"}
            icon={<GroupIcon />}
            label={"Grupos"}
            classes={{ root: classes.tab }}
          />
        </Tabs>
      </Paper>
      <Paper square elevation={0} className={clsx(classes.ticketOptionsBox, { [classes.escondido]: recolher })}>
        <div className={classes.botoesDeInicio}>
          <Button
            variant="outlined"
            color="primary"
            onClick={() => setNewTicketModalOpen(true)}
          >
            {i18n.t("ticketsManager.buttons.newTicket")}
          </Button>
          <Button
            variant="outlined"
            color="primary"
            onClick={() => setSendTemplateOpen(true)}
          >
            {i18n.t("ticketsManager.buttons.template")}
          </Button>
          <Button
            variant={filtrosAbertos ? "contained" : "outlined"}
            color="primary"
            className={classes.botaoFiltros}
            aria-expanded={filtrosAbertos}
            aria-label="Mostrar filtros"
            onClick={() => setFiltrosAbertos((v) => !v)}
          >
            <FilterListIcon fontSize="small" />
            {filtrosAtivos > 0 ? ` ${filtrosAtivos}` : ""}
          </Button>
        </div>
        <Can
          role={user.profile}
          perform="tickets-manager:showall"
          data={user}
          yes={() => (
            <FormControlLabel
              label={i18n.t("tickets.buttons.showAll")}
              labelPlacement="start"
              control={
                <Switch
                  size="small"
                  checked={showAllTickets}
                  onChange={() =>
                    setShowAllTickets((prevState) => !prevState)
                  }
                  name="showAllTickets"
                  color="primary"
                />
              }
            />
          )}
        />
        {/*
          O seletor de FILAS saiu daqui em 2026-09-17, a pedido do Fabio.
          `Queues` tem zero linhas no banco inteiro (quem atende primeiro é
          o agente de IA, e o ticket nasce sem fila), então ele era um botão
          que abria uma lista vazia — a mesma medição que já tirou o campo
          de fila do Novo e da transferência. O estado `selectedQueueIds`
          FICA, inicializado com as filas do usuário como antes: é ele que
          a lista manda ao servidor, e o servidor filtra
          `queueId IN (...) OR NULL`; sem o estado, mudaria o recorte.
        */}
      </Paper>

      {/*
        * Filtros de atendente e de conexão — fora dos TabPanel de propósito,
        * para valerem em Equipe, FixIA, Suporte, Resolvidos e Grupos ao mesmo
        * tempo. O de atendente MORAVA dentro da aba de Busca, e por isso não
        * servia para a pergunta que se faz todo dia ("o que está com o Fulano
        * agora?"): era preciso ir para a busca e digitar alguma coisa antes.
        *
        * Uma instância de cada. Duas escreveriam no mesmo estado, mas cada
        * Autocomplete guarda a própria seleção internamente e zera ao montar —
        * trocar de aba mostraria o campo vazio filtrando mesmo assim.
        *
        * Atendente é só admin, a mesma régua do "Mostrar todos": para quem não
        * é, a lista já vem restrita aos próprios atendimentos mais os
        * pendentes, e filtrar por outra pessoa devolveria um recorte sem
        * sentido.
        *
        * Conexão vale para TODOS os perfis, e a diferença não é descuido: ela
        * apenas RESTRINGE o que a pessoa já podia ver, sem revelar atendimento
        * de mais ninguém. Quem responde Varejo e Atacado no mesmo painel
        * precisa separar os dois, seja admin ou não.
        */}
      {/*
        * Etiqueta entrou na faixa em 2026-09-17, também pela mesma razão: o
        * filtro morava dentro da aba de Busca e não respondia "quem está com
        * IA Liberada agora?". Vale para todos os perfis (só restringe), e é
        * OU no servidor — duas etiquetas de estados excludentes com E
        * devolviam lista vazia. Como sempre há este filtro, a faixa passou a
        * existir sempre.
        */}
      <Paper
        square
        elevation={0}
        className={clsx(classes.faixaDeFiltros, {
          [classes.filtrosRecolhidos]: !filtrosAbertos,
          [classes.escondido]: recolher,
        })}
      >
        <div className={classes.pilulas} role="tablist" aria-label="Recorte da lista">
          {pilulas.map((p) => (
            <Chip
              key={p.valor}
              size="small"
              clickable
              role="tab"
              aria-selected={recorte === p.valor}
              label={p.rotulo}
              onClick={() => setRecorte(p.valor)}
              className={clsx(classes.pilula, {
                [classes.pilulaAtiva]: recorte === p.valor,
              })}
            />
          ))}
        </div>
        <div className={classes.filtro}>
          <TagsFilter onFiltered={handleSelectedTags} />
        </div>
        {podeFiltrarPorAtendente && (
          <div className={classes.filtro}>
            <UsersFilter onFiltered={handleSelectedUsers} />
          </div>
        )}
        <div className={classes.filtro}>
          <JanelaFilter value={janela} onChange={setJanela} />
        </div>
        {temMaisDeUmaConexao && (
          <div className={classes.filtro}>
            <ConnectionsFilter onFiltered={handleSelectedWhatsapps} />
          </div>
        )}
      </Paper>

      <TabPanel value={tab} name="open" className={classes.ticketsWrapper}>
        <div className={classes.linhaDasAbasDoAtendimento}>
        <Tabs
          value={tabOpen}
          onChange={handleChangeTabOpen}
          indicatorColor="primary"
          textColor="primary"
          variant="fullWidth"
        >
          {/* Ordem = o funil do lead: FixIA (IA atendendo) → Suporte (esperando
              humano assumir) → Equipe (humano atendendo). A seleção INICIAL
              continua na Equipe (o posto de trabalho do atendente) — as abas
              casam por VALUE, não por posição, então a ordem aqui é livre. */}
          <Tab
            label={
              <Badge
                className={classes.badge}
                badgeContent={pendingCount}
                /* O padrão do MUI é 99: sem isto a IBTECH, com centenas de
                   pendentes, mostraria "99+" nas três abas — e o número existe
                   justamente para dizer o tamanho da fila. */
                max={99999}
                color="secondary"
              >
                {i18n.t("ticketsList.pendingHeader")}
              </Badge>
            }
            value={"pending"}
          />
          {/* A aba só existe se houver uma tag chamada "Suporte". Sem ela,
              mostrar uma aba permanentemente vazia só confundiria. */}
          {supportTagId && (
            <Tab
              label={
                <Badge
                  className={classes.badge}
                  badgeContent={supportCount}
                  max={99999}
                  color="secondary"
                >
                  Suporte
                </Badge>
              }
              value={"support"}
            />
          )}
          <Tab
            label={
              <Badge
                className={classes.badge}
                badgeContent={openCount}
                max={99999}
                color="primary"
              >
                {i18n.t("ticketsList.assignedHeader")}
              </Badge>
            }
            value={"open"}
          />
        </Tabs>
        <Tooltip title={cabecalhoRecolhido ? "Mostrar busca e filtros" : "Recolher busca e filtros"}>
          <IconButton
            size="small"
            className={classes.botaoRecolher}
            aria-label={cabecalhoRecolhido ? "Mostrar busca e filtros" : "Recolher busca e filtros"}
            aria-expanded={!cabecalhoRecolhido}
            onClick={alternarCabecalho}
          >
            {/* Filtro valendo escondido: o ponto avisa, senão a lista
                recolhida parece estar faltando atendimento. */}
            <Badge
              color="primary"
              variant="dot"
              invisible={!(cabecalhoRecolhido && (filtrosAtivos > 0 || recorte !== "todas"))}
            >
              {cabecalhoRecolhido ? (
                <UnfoldMoreIcon fontSize="small" />
              ) : (
                <UnfoldLessIcon fontSize="small" />
              )}
            </Badge>
          </IconButton>
        </Tooltip>
        </div>
        <Paper className={classes.ticketsWrapper}>
          <TicketsList
            status="open"
            showAll={showAllTickets}
            isGroup="false"
            onlyUnread={onlyUnread}
            selectedQueueIds={selectedQueueIds}
            anyTags={selectedTags}
            users={selectedUsers}
            whatsapps={selectedWhatsapps}
            comOs={comOs}
            janela={janela}
            updateCount={(val) => setOpenCount(val)}
            style={applyPanelStyle("open")}
          />
          <TicketsList
            status="pending"
            isGroup="false"
            selectedQueueIds={selectedQueueIds}
            // Tickets com a tag Suporte saem daqui e vão para a aba Suporte,
            // senão o mesmo atendimento apareceria em dois lugares esperando.
            excludeTags={supportTags}
            anyTags={selectedTags}
            users={selectedUsers}
            whatsapps={selectedWhatsapps}
            comOs={comOs}
            janela={janela}
            updateCount={(val) => setPendingCount(val)}
            style={applyPanelStyle("pending")}
          />
          {/* Aba Suporte: aguardando alguém assumir E com a tag. Ao aceitar, o
              status vira "open" e o ticket passa a aparecer em Atendendo —
              deixa de casar com este filtro sem precisar tirar a tag. */}
          {supportTagId && (
            <TicketsList
              status="pending"
              isGroup="false"
              showAll={showAllTickets}
              selectedQueueIds={selectedQueueIds}
              tags={supportTags}
              anyTags={selectedTags}
              users={selectedUsers}
              whatsapps={selectedWhatsapps}
              comOs={comOs}
              janela={janela}
              updateCount={(val) => setSupportCount(val)}
              style={applyPanelStyle("support")}
            />
          )}
        </Paper>
      </TabPanel>
      <TabPanel value={tab} name="closed" className={classes.ticketsWrapper}>
        <TicketsList
          status="closed"
          showAll={true}
          isGroup="false"
          anyTags={selectedTags}
          users={selectedUsers}
          whatsapps={selectedWhatsapps}
          comOs={comOs}
          janela={janela}
          selectedQueueIds={selectedQueueIds}
        />
      </TabPanel>
      <TabPanel value={tab} name="group" className={classes.ticketsWrapper}>
        <TicketsList
          status="pending"
          showAll={true}
          isGroup="true"
          anyTags={selectedTags}
          users={selectedUsers}
          whatsapps={selectedWhatsapps}
          comOs={comOs}
          janela={janela}
          selectedQueueIds={selectedQueueIds}
        />
      </TabPanel>
      <TabPanel value={tab} name="search" className={classes.ticketsWrapper}>
        {/*
          A busca varre TODAS as situações — inclusive Resolvidos — porque este
          painel manda `showAll` e não manda `status`. Dizer isso na tela é o que
          tira a dúvida: sem a frase, quem procura um atendimento antigo não tem
          como saber se ele está fora do alcance ou se só não apareceu.
        */}
        <div className={classes.avisoDaBusca}>
          Procurando por nome, telefone e conteúdo das mensagens, em todas as
          situações — inclusive Resolvidos.
        </div>
        <TicketsList
          searchParam={searchParam}
          showAll={true}
          isGroup="false"
          anyTags={selectedTags}
          users={selectedUsers}
          whatsapps={selectedWhatsapps}
          comOs={comOs}
          janela={janela}
          selectedQueueIds={selectedQueueIds}
        />
      </TabPanel>
    </Paper>
  );
};

export default TicketsManagerTabs;
