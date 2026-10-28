import { useEffect, useRef, useState } from "react";
import { makeStyles } from "@material-ui/core/styles";

/*
 * O visual do quadro (react-trello) é UM só, usado pelo Kanban de
 * atendimentos e pelo quadro de O.S. Duas cópias deste CSS envelheceriam
 * separadas, e a diferença apareceria como "os dois quadros não parecem o
 * mesmo sistema". Saiu de pages/Kanban em 2026-10-28.
 *
 * As regras são globais (`.react-trello-*`): valem enquanto um componente
 * que chama `useEstiloDoQuadro` estiver montado.
 */
export const useEstiloDoQuadro = makeStyles((theme) => ({
  "@global": {
    // Medido no navegador (F12) — nao deduzido:
    //   board 752px | coluna 1129px | smooth-dnd min-height 622px (=70vh)
    // A coluna ficava MAIOR que o quadro porque `height: 100%` resolvia contra
    // um pai sem altura, e o `min-height: 70vh` inflava o conteudo.
    //
    // styled-components injeta depois do JSS, entao layout aqui precisa de
    // `!important` para vencer o estilo da biblioteca.

    // 0) A barra HORIZONTAL do quadro.
    //
    //    Era a padrao do navegador — larga, cinza e encostada no rodape —
    //    enquanto as barras verticais das colunas ja tinham tratamento proprio
    //    logo abaixo. O contraste entre as duas era o que saltava aos olhos.
    //
    //    Mesma espessura e mesmo raio das verticais (8px / 4px): as duas
    //    aparecem lado a lado no canto do quadro, e qualquer diferenca entre
    //    elas le como descuido.
    ".react-trello-board": {
      // Sem isto, passar do fim do quadro no trackpad dispara o "voltar" do
      // navegador e o atendente perde a tela.
      overscrollBehaviorX: "contain",
      "&::-webkit-scrollbar": {
        height: 8,
      },
      "&::-webkit-scrollbar-track": {
        backgroundColor:
          theme.palette.type === "light" ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.06)",
        borderRadius: 4,
      },
      "&::-webkit-scrollbar-thumb": {
        backgroundColor: theme.palette.type === "light" ? "#B5AEA1" : "#55556B",
        borderRadius: 4,
      },
      "&::-webkit-scrollbar-thumb:hover": {
        backgroundColor: theme.palette.type === "light" ? "#968D7E" : "#6B6B85",
      },
      scrollbarWidth: "thin",
      scrollbarColor:
        theme.palette.type === "light"
          ? "#B5AEA1 rgba(0,0,0,0.06)"
          : "#55556B rgba(255,255,255,0.06)",
    },

    // 1) Da altura ao contêiner intermediario, senao o 100% da coluna nao tem
    //    contra o que resolver.
    ".react-trello-board > div": {
      height: "100% !important",
      alignItems: "stretch !important",
    },

    // 1b) O smooth-dnd embrulha CADA COLUNA num
    //     `.smooth-dnd-draggable-wrapper` — o mesmo que faz com cada card.
    //     Esse embrulho tem altura automatica, entao o `height: 100%` da coluna
    //     resolvia contra o conteudo e ela ia a 1093px num quadro de 752px.
    //     Medido no F12; era o elo que faltava.
    //
    //     O `> div >` limita aos embrulhos DE COLUNA: os de card ficam mais
    //     fundo (dentro da coluna) e nao podem receber altura 100%.
    ".react-trello-board > div > .smooth-dnd-draggable-wrapper": {
      height: "100% !important",
    },

    // 2) A coluna segura o proprio conteudo em vez de crescer.
    //
    //    ATENCAO: aqui NAO entra `height`. A altura vem inline, em pixels, do
    //    `style` de cada coluna (ver `alturaColuna`) — e `!important` em folha
    //    de estilo VENCE estilo inline, entao um `height: 100% !important`
    //    aqui anularia a medicao silenciosamente.
    // Tentado em 2026-08-14 e REVERTIDO: passar a altura por variável CSS aqui
    // (`height: var(--altura-coluna)`) para poupar um render. As regras deste
    // arquivo usam `!important` porque o react-trello injeta CSS DEPOIS do JSS;
    // sem ele, a altura simplesmente não valia — as colunas encolhiam para o
    // tamanho do conteúdo e a rolagem sumia junto. Não repita.
    ".react-trello-lane": {
      overflow: "hidden !important",
      paddingBottom: 8,
    },

    // 3) O elemento que rola e o filho da coluna que CONTEM a lista.
    //    Nao da para usar `> div` simples: o LaneHeader foi substituido por um
    //    componente nosso, que tambem e <div>, e vinha antes (media 66px).
    //    `:has` mira pelo conteudo; o `nth-of-type(2)` cobre navegador antigo.
    ".react-trello-lane > div:has(> .smooth-dnd-container), .react-trello-lane > div:nth-of-type(2)": {
      flex: "1 1 auto !important",
      // Filho flex nasce com `min-height: auto` e CRESCE para caber o conteudo
      // em vez de rolar. Sem esta linha, `overflow-y` nao produz barra.
      minHeight: "0 !important",
      maxHeight: "none !important",
      alignSelf: "stretch !important",
      overflowY: "auto !important",
      overflowX: "hidden !important",
      paddingBottom: 12,
      paddingRight: 6,
      "&::-webkit-scrollbar": { width: 8 },
      "&::-webkit-scrollbar-track": {
        backgroundColor:
          theme.palette.type === "light" ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.06)",
        borderRadius: 4,
      },
      "&::-webkit-scrollbar-thumb": {
        backgroundColor: theme.palette.type === "light" ? "#B5AEA1" : "#55556B",
        borderRadius: 4,
      },
      "&::-webkit-scrollbar-thumb:hover": {
        backgroundColor: theme.palette.type === "light" ? "#968D7E" : "#6B6B85",
      },
      scrollbarWidth: "thin",
      scrollbarColor:
        theme.palette.type === "light"
          ? "#B5AEA1 rgba(0,0,0,0.06)"
          : "#55556B rgba(255,255,255,0.06)",
    },

    // 4) A area de soltar cobre a coluna inteira SEM forcar altura. Era
    //    `min-height: 70vh`, valor fixo que estufava a coluna para 1129px.
    ".react-trello-lane .smooth-dnd-container": {
      minHeight: "100% !important",
      boxSizing: "border-box",
    },

    ".react-trello-card": {
      backgroundColor:
        theme.palette.type === "light"
          ? "#FFFFFF !important"
          : `${theme.palette.superficie2} !important`,
      border:
        theme.palette.type === "light"
          ? "1px solid #DFDBD2 !important"
          : `1px solid ${theme.palette.bordaForte} !important`,
      borderRadius: "10px !important",
      boxShadow:
        theme.palette.type === "light"
          ? "0 1px 3px rgba(0,0,0,0.07) !important"
          : "0 1px 3px rgba(0,0,0,0.35) !important",
      padding: "10px 12px !important",
      marginBottom: "8px !important",
      transition: "border-color 0.15s ease, box-shadow 0.15s ease",
      // Uma coluna cheia rola centenas de cards. Fora da tela, o navegador
      // pula o trabalho de layout e pintura. Medi 196px por card no F12.
      contentVisibility: "auto",
      containIntrinsicSize: "auto 196px",
      "&:hover": {
        borderColor:
          theme.palette.type === "light" ? "#B9A9F0 !important" : "#6B5BA8 !important",
        boxShadow:
          theme.palette.type === "light"
            ? "0 3px 10px rgba(104,46,227,0.13) !important"
            : "0 3px 10px rgba(0,0,0,0.5) !important",
      },
    },

    // O react-trello pinta o título (nome do lead) e o "Ticket nº" de preto e
    // o corpo do card de #4D4D4D, fixos. No claro serve; no escuro o nome
    // sumia no fundo e o texto sem cor própria (ex.: nome do atendente) ficava
    // cinza-chumbo sobre cinza.
    ...(theme.palette.type === "dark"
      ? {
          ".react-trello-card > header > span:first-of-type": {
            color: `${theme.palette.tinta} !important`,
          },
          ".react-trello-card > header > span:not(:first-of-type)": {
            color: `${theme.palette.tintaFraca} !important`,
          },
          ".react-trello-card > div": {
            color: `${theme.palette.tintaSuave} !important`,
          },
        }
      : {}),
  },
}));

// Os cartões do react-trello são montados como JSX solto, fora do makeStyles,
// então precisam das cores em mão.
export const tomDoQuadro = (theme) => {
  const escuro = theme.palette.type === "dark";
  return {
    fraco: escuro ? theme.palette.tintaFraca : "#888888",
    medio: escuro ? theme.palette.tintaSuave : "#666666",
    linha: escuro ? theme.palette.bordaForte : "#E0E0E0",
    neutro: escuro ? theme.palette.superficie3 : "#EEEEEE",
    destaque: theme.palette.primary.main,
    valor: escuro ? "#4ECB8D" : "#159F5B",
    // A coluna fica entre a página e o card: mais escura que o creme da página,
    // mais clara que... nada — o card é branco puro. São três camadas, e é a
    // diferença entre elas que faz o card ter contorno perceptível. No escuro
    // a ordem se inverte: a coluna é o degrau ACIMA do canvas, e o card acima
    // dela.
    coluna: escuro ? theme.palette.superficie : "#EDEAE2",
    texto: escuro ? theme.palette.tinta : "#222222",
  };
};

/**
 * Mede a altura que a coluna tem dentro do quadro. Devolve o ref para pôr no
 * embrulho do <Board> e a altura em pixels (0 até a primeira medição).
 */
export const useAlturaDaColuna = () => {
  // A altura da coluna vem MEDIDA, em pixels, e não por `height: 100%`.
  //
  // Motivo: entre o quadro e a coluna há uma cadeia de contêineres do
  // react-trello e do smooth-dnd, e basta um deles ficar com altura automática
  // para o percentual resolver contra o conteúdo — foi o que aconteceu
  // (coluna com 1093px dentro de um quadro de 752px). Pixel não tem pai.
  const boardWrapRef = useRef(null);
  const [alturaColuna, setAlturaColuna] = useState(0);

  useEffect(() => {
    const el = boardWrapRef.current;
    if (!el) return;

    // Mede o espaço que a coluna REALMENTE tem dentro do quadro.
    //
    // Medido no navegador, com a aplicação em produção (não deduzido):
    //   quadro .......... 763px de altura, padding 5px em cima e 5px embaixo
    //   coluna .......... margin 5px em cima e 5px embaixo
    // Sobram 763 - 10 - 10 = 743px. Dar 763 à coluna a fazia transbordar 20px
    // e o rodapé dela cobria a faixa da barra horizontal — era isso que fazia
    // a rolagem mal aparecer.
    //
    // Antes a conta saía do `clientHeight` do EMBRULHO, que ainda por cima
    // inclui os 8px de padding dele em cada lado.
    //
    // Os valores vêm do DOM em vez de constantes: padding e margin são do
    // react-trello, e uma atualização da biblioteca mudaria os números sem
    // avisar.
    const medir = () => {
      const board = el.querySelector(".react-trello-board");
      if (!board) {
        setAlturaColuna(el.clientHeight);
        return;
      }

      const csBoard = getComputedStyle(board);
      const util =
        board.clientHeight -
        parseFloat(csBoard.paddingTop || 0) -
        parseFloat(csBoard.paddingBottom || 0);

      const lane = board.querySelector(".react-trello-lane");
      const csLane = lane ? getComputedStyle(lane) : null;
      const margens = csLane
        ? parseFloat(csLane.marginTop || 0) + parseFloat(csLane.marginBottom || 0)
        : 0;

      setAlturaColuna(Math.max(0, util - margens));
    };
    medir();
    // Acompanha redimensionamento da janela e abrir/fechar da sidebar.
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", medir);
      return () => window.removeEventListener("resize", medir);
    }
    const ro = new ResizeObserver(medir);
    ro.observe(el);

    // O quadro também: a barra só aparece quando entram colunas suficientes
    // para transbordar, e nesse instante quem muda de tamanho é a caixa de
    // conteúdo DELE, não a do embrulho. Sem observar aqui, a primeira medição
    // (feita com o quadro ainda vazio) ficaria valendo para sempre.
    //
    // Não há risco de laço: a altura da coluna não influi no transbordo
    // horizontal, que depende da largura e do número de colunas.
    const board = el.querySelector(".react-trello-board");
    if (board) ro.observe(board);

    return () => ro.disconnect();
  }, []);
  return [boardWrapRef, alturaColuna];
};

/*
 * Os botões dentro do card (ação principal, secundária e ícone). Espalhados
 * no useStyles de quem monta cards: `...botoesDoCard(theme)`.
 */
export const botoesDoCard = (theme) => ({
  /*
   * O padding e o `nowrap` são o que faz as TRÊS ações caberem na linha.
   *
   * Com `8px 12px` e o rótulo livre para quebrar, "Ver detalhes" virava duas
   * linhas assim que o botão de ligar entrou — e a linha inteira dobrava de
   * altura, empurrando o card. O card do Kanban tem ~270px e sobram ~238
   * depois do respiro interno; três botões nesse padding pedem ~258.
   */
  button: {
    background: theme.palette.primary.main,
    border: "none",
    padding: "6px 10px",
    // Branco fixo: no escuro a primária é um roxo CLARO, e branco sobre ele
    // some. Quem sabe a cor certa é o próprio tema.
    color: theme.palette.primary.contrastText,
    fontWeight: "bold",
    borderRadius: "8px",
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
  /*
   * "Ver detalhes" recua para secundário porque agora divide a linha com
   * "Conversar". Duas ações cheias lado a lado no card competiriam entre si, e
   * a que interessa no dia a dia é falar com o lead.
   */
  buttonSecundario: {
    background: "transparent",
    border: `1px solid ${theme.palette.borda}`,
    padding: "6px 10px",
    color: theme.palette.text.secondary,
    fontWeight: 600,
    borderRadius: "8px",
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
  /*
   * "Ligar" entra como ÍCONE, não como um terceiro botão com rótulo.
   *
   * O comentário acima já registra que duas ações cheias lado a lado
   * competem entre si; uma terceira com texto espremeria as três e faria a
   * mais usada ("Conversar") encolher. Ícone com Tooltip e aria-label é a
   * régua que o resto do sistema já segue para ação secundária.
   */
  buttonIcone: {
    background: "transparent",
    border: `1px solid ${theme.palette.borda}`,
    padding: 0,
    color: theme.palette.text.secondary,
    borderRadius: "8px",
    cursor: "pointer",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    /*
     * Quadrado FIXO, e `flexShrink: 0`.
     *
     * Sem tamanho próprio ele herdava a altura da linha (o flex estica por
     * padrão) e virava um retângulo alto e estreito quando "Ver detalhes"
     * quebrava — foi o que apareceu no print. Com 32px ele é do tamanho do
     * alvo de toque e não participa da disputa por largura.
     */
    width: 32,
    height: 32,
    flexShrink: 0,
  },
});
