import React, { useState, useEffect } from "react";

import "react-toastify/dist/ReactToastify.css";
import { QueryClient, QueryClientProvider } from "react-query";

import {enUS, ptBR, esES} from "@material-ui/core/locale";
import { createTheme, ThemeProvider } from "@material-ui/core/styles";
import {
    createTheme as criarTemaV5,
    ThemeProvider as ThemeProviderV5,
} from "@mui/material/styles";
import { useMediaQuery } from "@material-ui/core";
import ColorModeContext from "./layout/themeContext";
import { SocketContext, SocketManager } from './context/Socket/SocketContext';

import Routes from "./routes";

const queryClient = new QueryClient();

// O mesmo corte do `theme.breakpoints.down("xs")` (abaixo de 600px). Escrito
// à mão porque os overrides são montados antes de o tema existir.
const CELULAR = "@media (max-width:599.95px)";

/*
 * As duas paletas, lado a lado.
 *
 * O modo escuro tinha nascido do atendechat original: `#666`, `#333` e `#222`
 * soltos, sem relação entre si. Na prática o painel ficava remendado — a
 * sidebar cinza-médio (`#666`) ao lado da conversa azul-tinta (`#1C1C2E`), com
 * o fio de separação ainda no creme do modo claro. Pior: o `background.paper`
 * nunca foi definido, então TODO `Paper` (as 24 telas de listagem, os diálogos,
 * a gaveta) caía no cinza `#424242` padrão do MUI, que não pertence a paleta
 * nenhuma.
 *
 * Agora cada tom tem nome e existe nos dois modos. Nada fora daqui deve
 * escolher cor: quem precisar de uma superfície pede `palette.superficie`.
 *
 * Os valores do modo claro são exatamente os que já estavam no ar — este
 * arquivo só lhes deu nome.
 */
const PALETAS = {
    light: {
        // A marca só aparece em ação e estado ativo (ver CLAUDE.md).
        marca: "#682EE3",
        marcaForte: "#5A27C7",
        marcaSuave: "rgba(104,46,227,0.07)",
        marcaSuaveForte: "rgba(104,46,227,0.12)",
        marcaBorda: "rgba(104,46,227,0.40)",
        marcaTexto: "#FFFFFF",

        canvas: "#F5F3EF",      // o fundo da página
        superficie: "#FFFFFF",  // o que se apoia nela: papel, card, sidebar
        superficie2: "#EAE8E3", // um degrau acima: cabeçalho de tabela, campo
        superficie3: "#E5E2DC", // painéis laterais, abas

        borda: "#E5E2DA",
        bordaForte: "#DDD9D0",
        bordaSuave: "#ECE9E2",  // divisória entre linhas de tabela

        tinta: "#1A1A1A",
        tintaSuave: "#6B6B6B",
        tintaFraca: "#8A8A93",

        trilho: "#C4BDDB",      // polegar da barra de rolagem
        trilhoSuave: "#DDD9D0",

        /*
         * Cor dos ícones do menu, uma por grupo (pedido do Fabio, 02/12/2026).
         * Nenhuma é roxa: o roxo continua sendo só do item ATIVO. Todas passam
         * de 3:1 sobre a sidebar, o mínimo para elemento de interface.
         */
        iconesDoMenu: {
            atendimento: "#2563EB",
            loja: "#C2410C",
            indicadores: "#15803D",
            marketing: "#DB2777",
            administracao: "#0F766E",
        },
    },
    dark: {
        /*
         * O roxo da marca não sobrevive ao fundo escuro: `#682EE3` sobre o
         * canvas dá 2,5:1 — abaixo dos 3:1 mínimos até para um elemento de
         * interface. Era por isso que o tema antigo trocava a primária por
         * BRANCO no escuro, e com ela ia embora qualquer traço da marca.
         *
         * A saída é clarear o mesmo matiz em vez de abandoná-lo: `#A78BFA`
         * mantém o roxo e dá 6,2:1 sobre a superfície. Como ele é claro, o MUI
         * calcula sozinho texto ESCURO para o botão `contained` — que é o
         * padrão certo no escuro, não branco sobre roxo.
         */
        marca: "#A78BFA",
        marcaForte: "#BCA5FF",
        marcaSuave: "rgba(167,139,250,0.12)",
        marcaSuaveForte: "rgba(167,139,250,0.20)",
        marcaBorda: "rgba(167,139,250,0.45)",
        marcaTexto: "#1A1235",

        canvas: "#15151F",
        superficie: "#1E1E2B",
        superficie2: "#282836",
        superficie3: "#32323F",

        borda: "#2F2F3E",
        bordaForte: "#3C3C4E",
        bordaSuave: "#2A2A38",

        /*
         * Medido, não escolhido a olho (contraste WCAG contra `superficie2`,
         * o fundo mais claro em que cada um pode cair):
         *   tinta ......... 12,4:1
         *   tintaSuave ....  5,8:1
         *   tintaFraca ....  4,5:1  ← era #7E7E90, que dava 3,6:1
         * `tintaFraca` carrega legenda e amostra ("mediana, 254 casos"), que é
         * texto para ler, não decoração — por isso ela também tem de passar.
         */
        tinta: "#ECECF2",
        tintaSuave: "#A2A2B2",
        tintaFraca: "#8E8EA0",

        trilho: "#3C3C4E",
        trilhoSuave: "#2F2F3E",

        // Os mesmos matizes, claros: os escuros somem na sidebar escura.
        iconesDoMenu: {
            atendimento: "#60A5FA",
            loja: "#FB923C",
            indicadores: "#4ADE80",
            marketing: "#F472B6",
            administracao: "#2DD4BF",
        },
    },
};

const App = () => {
    const [locale, setLocale] = useState();

    const prefersDarkMode = useMediaQuery("(prefers-color-scheme: dark)");
    const preferredTheme = window.localStorage.getItem("preferredTheme");
    const [mode, setMode] = useState(preferredTheme ? preferredTheme : prefersDarkMode ? "dark" : "light");

    const colorMode = React.useMemo(
        () => ({
            toggleColorMode: () => {
                setMode((prevMode) => (prevMode === "light" ? "dark" : "light"));
            },
        }),
        []
    );

    const c = PALETAS[mode] || PALETAS.light;
    const claro = mode === "light";

    const theme = createTheme(
        {
            shape: {
                borderRadius: 10,
            },
            typography: {
                fontFamily: '"Inter", "Roboto", "Helvetica", "Arial", sans-serif',
                button: {
                    textTransform: "none",
                    fontWeight: 600,
                },
                h6: { fontWeight: 600 },
            },
            props: {
                MuiButton: { disableElevation: true },
                MuiAppBar: { elevation: 0 },
            },
            overrides: {
                // O `CssBaseline` das telas públicas (Login, Signup,
                // ForgetPassword) fica DENTRO do ThemeProvider, então é por
                // aqui que o fundo da página acompanha o modo. Sem isto o
                // `body` continuava branco e vazava nas bordas.
                MuiCssBaseline: {
                    "@global": {
                        body: {
                            backgroundColor: c.canvas,
                            color: c.tinta,
                        },
                    },
                },
                MuiButton: {
                    root: {
                        borderRadius: 10,
                        padding: "7px 18px",
                        // Foco visível no teclado — o outline padrão some com o
                        // borderRadius e deixa a navegação por Tab às cegas.
                        "&:focus-visible": {
                            outline: `2px solid ${c.marca}`,
                            outlineOffset: 2,
                        },
                    },
                    contained: {
                        boxShadow: "none",
                        "&:hover": {
                            boxShadow: "none",
                        },
                    },
                    // Ação secundária tem que recuar. Antes toda ação era
                    // `contained primary`, então nada se destacava.
                    outlined: {
                        borderColor: c.bordaForte,
                    },
                    outlinedPrimary: {
                        borderColor: c.marcaBorda,
                        "&:hover": {
                            borderColor: c.marca,
                            backgroundColor: c.marcaSuave,
                        },
                    },
                },
                MuiIconButton: {
                    root: {
                        "&:focus-visible": {
                            outline: `2px solid ${c.marca}`,
                            outlineOffset: 1,
                        },
                    },
                },
                MuiPaper: {
                    rounded: {
                        borderRadius: 14,
                    },
                    outlined: {
                        border: `1px solid ${c.borda}`,
                    },
                },
                MuiCard: {
                    root: {
                        borderRadius: 14,
                        border: `1px solid ${c.borda}`,
                        // Sombra é ausência de luz: no escuro ela não separa
                        // nada do fundo, quem separa é a borda.
                        boxShadow: claro ? "0 2px 10px rgba(0,0,0,0.05)" : "none",
                    },
                },
                // No celular a margem padrão de 32px em volta do diálogo comia
                // 64px de uma tela de 390: formulários como o da O.S. e o de
                // novo atendimento ficavam espremidos com folga sobrando.
                MuiDialog: {
                    paper: {
                        borderRadius: 16,
                        [CELULAR]: {
                            margin: 12,
                        },
                    },
                    paperScrollPaper: {
                        [CELULAR]: {
                            maxHeight: "calc(100% - 24px)",
                        },
                    },
                    paperFullWidth: {
                        [CELULAR]: {
                            width: "calc(100% - 24px)",
                        },
                    },
                    paperWidthXs: { [CELULAR]: { maxWidth: "calc(100% - 24px)" } },
                    paperWidthSm: { [CELULAR]: { maxWidth: "calc(100% - 24px)" } },
                    paperWidthMd: { [CELULAR]: { maxWidth: "calc(100% - 24px)" } },
                    paperWidthLg: { [CELULAR]: { maxWidth: "calc(100% - 24px)" } },
                },
                MuiDialogContent: {
                    root: {
                        [CELULAR]: {
                            padding: "8px 14px",
                        },
                    },
                },
                MuiDialogTitle: {
                    root: {
                        "& .MuiTypography-root": {
                            fontWeight: 600,
                        },
                        [CELULAR]: {
                            padding: "14px 14px 8px",
                        },
                    },
                },
                MuiDialogActions: {
                    root: {
                        // Diálogo com muitas ações (O.S.: PDF, etiqueta, link,
                        // enviar, cancelar, salvar) espremia os rótulos em
                        // duas linhas cortadas já no tablet. Quebra a fileira
                        // em qualquer largura, nunca o rótulo de um botão.
                        flexWrap: "wrap",
                        rowGap: 4,
                        "& .MuiButton-root": {
                            whiteSpace: "nowrap",
                        },
                        [CELULAR]: {
                            padding: "8px 14px 12px",
                        },
                    },
                },
                MuiTableHead: {
                    root: {
                        "& .MuiTableCell-head": {
                            fontWeight: 700,
                            color: claro ? "#3A3A42" : c.tinta,
                            backgroundColor: claro ? "#F5F3EF" : c.superficie2,
                        },
                    },
                },
                MuiChip: {
                    root: {
                        borderRadius: 8,
                        fontWeight: 500,
                    },
                },
                MuiTab: {
                    root: {
                        textTransform: "none",
                        fontWeight: 600,
                    },
                    // O MUI dá 160px mínimos a cada aba a partir de 600px. Nas
                    // abas que dividem a largura (FixIA/Suporte/Equipe) isso
                    // somava 480px numa coluna de 368 no notebook, e a primeira
                    // aba ficava escondida à esquerda. Aqui quem manda é o flex.
                    fullWidth: {
                        minWidth: 0,
                        paddingLeft: 8,
                        paddingRight: 8,
                    },
                },
                MuiListItem: {
                    root: {
                        // Era o roxo do modo claro fixo: sobre o fundo escuro
                        // o item selecionado ficava indistinguível dos demais.
                        "&.Mui-selected": {
                            backgroundColor: c.marcaSuave,
                        },
                        "&.Mui-selected:hover": {
                            backgroundColor: c.marcaSuaveForte,
                        },
                    },
                },
                // Tabela larga no celular rola de lado dentro do Paper; o que
                // dá para fazer em todas de uma vez é gastar menos espaço por
                // célula (16px de cada lado era um terço de uma coluna).
                MuiTableCell: {
                    root: {
                        borderBottom: `1px solid ${c.bordaSuave}`,
                        [CELULAR]: {
                            padding: "8px 10px",
                            fontSize: 13,
                        },
                    },
                    sizeSmall: {
                        [CELULAR]: {
                            padding: "6px 8px",
                        },
                    },
                    // A tabela já rola de lado no celular; sem isto o título
                    // da coluna quebrava palavra a palavra ("Lista / de /
                    // Contatos") e o cabeçalho ficava mais alto que as linhas.
                    head: {
                        [CELULAR]: {
                            whiteSpace: "nowrap",
                        },
                    },
                },
                MuiDivider: {
                    root: {
                        backgroundColor: c.bordaSuave,
                    },
                },
                // No escuro o campo desenhado só pela borda some: o contorno
                // padrão do MUI é branco a 23%. Uma superfície própria devolve
                // ao campo a cara de campo.
                MuiOutlinedInput: {
                    root: {
                        borderRadius: 10,
                        backgroundColor: claro ? "transparent" : c.superficie2,
                    },
                    notchedOutline: {
                        borderColor: c.borda,
                    },
                },
            },
            scrollbarStyles: {
                "&::-webkit-scrollbar": {
                    width: '6px',
                    height: '6px',
                },
                "&::-webkit-scrollbar-thumb": {
                    backgroundColor: c.trilho,
                    borderRadius: "3px",
                },
                "&::-webkit-scrollbar-track": {
                    backgroundColor: "transparent",
                },
            },
            scrollbarStylesSoft: {
                "&::-webkit-scrollbar": {
                    width: "6px",
                },
                "&::-webkit-scrollbar-thumb": {
                    backgroundColor: c.trilhoSuave,
                    borderRadius: "3px",
                },
            },
            palette: {
                type: mode,
                primary: { main: c.marca, dark: c.marcaForte, contrastText: c.marcaTexto },

                // Sem isto o MUI escolhia sozinho no escuro: `#303030` de fundo
                // e `#424242` de papel — um cinza que não conversa com nada.
                // É esta linha que conserta de uma vez a gaveta, os diálogos e
                // o `Paper` das 24 telas de listagem.
                background: { default: c.canvas, paper: c.superficie },
                text: { primary: c.tinta, secondary: c.tintaSuave, disabled: c.tintaFraca },
                divider: c.bordaSuave,

                // Os tokens crus, para quem precisa de uma superfície ou de um
                // fio sem inventar o valor.
                canvas: c.canvas,
                superficie: c.superficie,
                superficie2: c.superficie2,
                superficie3: c.superficie3,
                borda: c.borda,
                bordaForte: c.bordaForte,
                bordaSuave: c.bordaSuave,
                tinta: c.tinta,
                tintaSuave: c.tintaSuave,
                tintaFraca: c.tintaFraca,
                marcaSuave: c.marcaSuave,
                marcaSuaveForte: c.marcaSuaveForte,
                iconesDoMenu: c.iconesDoMenu,

                textPrimary: c.marca,
                borderPrimary: c.marca,
                dark: { main: c.tinta },
                light: { main: claro ? "#F3F3F3" : c.superficie2 },

                /*
                 * Daqui para baixo são os nomes herdados do atendechat. Cada um
                 * virou um apelido de um tom da paleta — antes eram `#666`,
                 * `#333` e `#222` escolhidos avulso, e o resultado era a
                 * sidebar cinza-médio encostada na conversa azul-tinta.
                 */
                tabHeaderBackground: claro ? "#E8E5DF" : c.superficie2,
                optionsBackground: claro ? "#F5F3EF" : c.canvas,
                options: claro ? "#F5F3EF" : c.superficie2,
                fontecor: claro ? "#128c7e" : c.tinta,
                fancyBackground: c.canvas,
                bordabox: c.borda,
                newmessagebox: claro ? "#EAE8E3" : c.superficie2,
                inputdigita: claro ? "#fff" : c.superficie2,
                contactdrawer: claro ? "#fff" : c.superficie,
                announcements: claro ? "#EAE8E3" : c.superficie2,
                login: claro ? "#fff" : c.superficie,
                announcementspopover: claro ? "#fff" : c.superficie,
                chatlist: claro ? "#EAE8E3" : c.superficie2,
                boxlist: claro ? "#E5E2DC" : c.superficie,
                boxchatlist: claro ? "#E5E2DC" : c.superficie2,
                total: claro ? "#fff" : c.superficie,
                messageIcons: claro ? "#6B6B6B" : c.tintaSuave,
                inputBackground: claro ? "#FFFFFF" : c.superficie2,
                // A barra superior era um bloco roxo sólido — o traço mais
                // datado da interface, e ainda engolia a logo (roxo no roxo).
                // Agora é superfície: branca como a sidebar, separada do
                // conteúdo por um fio. O roxo fica para a ação.
                barraSuperior: c.superficie,
                // Tinta e fio da moldura (topo e cabeçalho da sidebar).
                chromeText: c.tinta,
                chromeTextMuted: c.tintaSuave,
                chromeBorder: c.borda,
                boxticket: claro ? "#E8E5DF" : c.superficie,
                campaigntab: claro ? "#E5E2DC" : c.superficie2,
                mediainput: claro ? "#EAE8E3" : c.superficie2,
            },
            mode,
        },
        locale
    );

    /*
     * O SEGUNDO tema, e ele não é redundância.
     *
     * Parte do sistema é MUI v5 (`@mui/material`), e não por escolha: o
     * FlowBuilder veio assim. São o SpeedDial que adiciona blocos, os
     * `TextField`/`Checkbox`/`Slider`/`Autocomplete` dos modais dele e os
     * seletores de data do `@mui/x-date-pickers` no Dashboard.
     *
     * O `ThemeProvider` do v4 não alcança nenhum deles — são bibliotecas
     * diferentes, com contextos diferentes. Sem este provider o v5 cai no tema
     * PADRÃO dele, que é claro e azul: os campos ficavam com fundo claro no
     * modo escuro e o botão de adicionar bloco vinha no azul `#1976d2` do MUI,
     * no meio de um sistema roxo.
     *
     * Não há conflito de estilo entre os dois: o v4 escreve via JSS e o v5 via
     * emotion. O que eles precisam é concordar na PALETA — por isso os dois
     * saem dos mesmos tokens.
     */
    const temaV5 = React.useMemo(
        () =>
            criarTemaV5({
                palette: {
                    mode,
                    primary: { main: c.marca, contrastText: c.marcaTexto },
                    background: { default: c.canvas, paper: c.superficie },
                    text: {
                        primary: c.tinta,
                        secondary: c.tintaSuave,
                        disabled: c.tintaFraca,
                    },
                    divider: c.bordaSuave,
                },
                shape: { borderRadius: 10 },
                typography: {
                    fontFamily: '"Inter", "Roboto", "Helvetica", "Arial", sans-serif',
                    button: { textTransform: "none", fontWeight: 600 },
                },
                components: {
                    MuiPaper: { styleOverrides: { rounded: { borderRadius: 14 } } },
                    MuiButton: { defaultProps: { disableElevation: true } },
                },
            }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [mode]
    );

    useEffect(() => {
        const i18nlocale = localStorage.getItem("i18nextLng");
        const browserLocale = i18nlocale?.substring(0, 2) ?? 'pt';

        if (browserLocale === "pt"){
            setLocale(ptBR);
        }else if( browserLocale === "en" ) {
            setLocale(enUS)
        }else if( browserLocale === "es" )
            setLocale(esES)

    }, []);

    useEffect(() => {
        window.localStorage.setItem("preferredTheme", mode);
    }, [mode]);

    // O `CssBaseline` do `index.js` fica FORA do ThemeProvider, então pinta o
    // `body` com o tema padrão do MUI — branco. Quem está no modo escuro via
    // isso como um vazamento claro na borracha do scroll e num piscar branco a
    // cada recarga. O `color-scheme` de quebra escurece as barras de rolagem
    // nativas e os controles do navegador.
    useEffect(() => {
        const tom = PALETAS[mode] || PALETAS.light;
        document.body.style.backgroundColor = tom.canvas;
        document.documentElement.style.colorScheme = mode;
    }, [mode]);



    return (
        <ColorModeContext.Provider value={{ colorMode }}>
            <ThemeProviderV5 theme={temaV5}>
                <ThemeProvider theme={theme}>
                    <QueryClientProvider client={queryClient}>
                      <SocketContext.Provider value={SocketManager}>
                          <Routes />
                      </SocketContext.Provider>
                    </QueryClientProvider>
                </ThemeProvider>
            </ThemeProviderV5>
        </ColorModeContext.Provider>
    );
};

export default App;
