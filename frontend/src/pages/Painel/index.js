import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from "react";
import { useHistory } from "react-router-dom";

import IconButton from "@material-ui/core/IconButton";
import InputAdornment from "@material-ui/core/InputAdornment";
import TextField from "@material-ui/core/TextField";
import Tooltip from "@material-ui/core/Tooltip";
import { makeStyles } from "@material-ui/core/styles";
import { green } from "@material-ui/core/colors";
import ForumOutlinedIcon from "@material-ui/icons/ForumOutlined";
import RefreshOutlinedIcon from "@material-ui/icons/RefreshOutlined";
import SearchIcon from "@material-ui/icons/Search";

import ContentLoading from "../../components/ContentLoading";
import MainHeader from "../../components/MainHeader";
import MainHeaderButtonsWrapper from "../../components/MainHeaderButtonsWrapper";
import PainelTicketCard from "../../components/PainelTicketCard";
import Title from "../../components/Title";
import UserAvatar from "../../components/UserAvatar";
import { TiqueDoPainelProvider } from "../../context/Painel/TiqueDoPainel";
import { SocketContext } from "../../context/Socket/SocketContext";
import toastError from "../../errors/toastError";
import api from "../../services/api";

/*
 * Painel "Ao vivo" — os atendimentos em andamento repartidos por atendente.
 *
 * É de LEITURA: clicar num card abre a conversa. Quem move atendimento
 * continua sendo o Aceitar e o Transferir, que passam pelo
 * `UpdateTicketService` — é ele que pausa o agente de IA, emite os eventos de
 * socket e carimba a linha do tempo. Arrastar aqui seria um segundo caminho
 * para a mesma coisa, e os dois divergiriam justamente no silêncio.
 */

/**
 * Quantos cards cada coluna monta de uma vez, crescendo conforme se rola.
 *
 * A maior coluna medida na produção tem **373 cards** (Heisentech, `open` sem
 * atendente). Montar todos de saída é o que já pesava no Kanban antes da
 * paginação por coluna; 20 é o mesmo número escolhido lá, e pelo mesmo motivo:
 * precisa nascer com barra de rolagem para haver o que rolar.
 */
const CARDS_POR_PAGINA = 20;

/** Distância do fim da coluna que dispara a próxima leva. */
const MARGEM_DE_ROLAGEM = 240;

/**
 * Piso entre duas leituras da API.
 *
 * O painel recarrega quando o socket avisa que algo mudou, e numa empresa
 * movimentada isso é várias vezes por minuto. Sem o piso, cada mensagem
 * recebida custaria uma consulta que varre os atendimentos ativos inteiros.
 */
const INTERVALO_MINIMO_MS = 5000;

/** Rede de segurança: mesmo sem socket nenhum, o painel não envelhece calado. */
const RECARGA_PERIODICA_MS = 60000;

const useStyles = makeStyles(theme => ({
  raiz: {
    display: "flex",
    flexDirection: "column",
    height: "100%",
    padding: theme.spacing(2),
    minWidth: 0
  },
  /*
   * Grade que QUEBRA em linhas, e não uma faixa que rola para o lado.
   *
   * O painel tem uma coluna por atendente, e a operação com mais gente tem
   * dezenas: numa faixa horizontal, quem está na ponta direita só existe
   * depois de arrastar, e "quem está livre agora" — metade da pergunta que
   * traz alguém aqui — fica fora da tela. Em grade, todas as colunas cabem no
   * mesmo retrato e a página rola de cima para baixo, que é o gesto que o
   * mouse e o teclado já fazem sem pensar.
   */
  quadro: {
    flex: 1,
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(270px, 1fr))",
    gap: theme.spacing(1.5),
    alignContent: "start",
    overflowY: "auto",
    overflowX: "hidden",
    paddingBottom: theme.spacing(1)
  },
  coluna: {
    display: "flex",
    flexDirection: "column",
    /*
     * Altura FIXA, e não "até onde o conteúdo for".
     *
     * Numa grade, a linha toda assume a altura da célula mais alta: a coluna
     * de 373 cards (Heisentech, `open` sem atendente) empurraria as quatro
     * vizinhas vazias para fora da tela e desfaria justamente o ganho da
     * grade. Com altura fixa, cada coluna rola por dentro.
     */
    height: 340,
    background: theme.palette.superficie3,
    border: `1px solid ${theme.palette.borda}`,
    borderRadius: 10,
    overflow: "hidden"
  },
  cabecalhoDaColuna: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(1),
    padding: theme.spacing(1, 1.25),
    background: theme.palette.superficie,
    borderBottom: `1px solid ${theme.palette.borda}`
  },
  /*
   * Pendentes em vermelho sólido, e é a única coluna que ganha cor.
   *
   * Ela não é "mais uma pessoa": é o que ninguém pegou ainda, a fila que o
   * painel existe para não deixar crescer calada. Medido em 2026-08-24, em 12
   * das 18 empresas ela é a maior coluna do quadro. Pintar duas colunas
   * desfaria o efeito — quando tudo destaca, nada destaca.
   */
  cabecalhoPendentes: {
    background: theme.palette.error.main,
    borderBottomColor: theme.palette.error.main
  },
  nomeDaColunaClara: {
    color: "#FFF"
  },
  nomeDaColuna: {
    flex: 1,
    minWidth: 0,
    fontWeight: 700,
    fontSize: "0.8125rem",
    color: theme.palette.tinta,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap"
  },
  // Marcador de "está com o painel aberto agora". `Users.online` é escrito na
  // conexão do socket e zerado pelo job depois de 5 min sem sinal.
  pontoOnline: {
    width: 8,
    height: 8,
    borderRadius: "50%",
    flexShrink: 0,
    background: theme.palette.success.main
  },
  /*
   * Pílula própria, e não o `Badge` do MUI: aquele nasce ancorado num filho
   * (position absolute + transform) e teria de ser desmontado item a item para
   * viver numa linha de cabeçalho. É a mesma armadilha já anotada no selo do
   * atendente no card da lista de atendimentos.
   */
  contador: {
    flexShrink: 0,
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    padding: "2px 8px",
    borderRadius: 10,
    background: theme.palette.superficie2,
    color: theme.palette.tintaSuave,
    fontSize: "0.6875rem",
    fontWeight: 700,
    lineHeight: 1.5
  },
  contadorCheio: {
    background: theme.palette.primary.main,
    color: theme.palette.primary.contrastText
  },
  // Sobre o vermelho de Pendentes, a pílula é o próprio fundo clareado: a
  // primária roxa ali brigaria com o vermelho, e o cinza sumiria.
  contadorClaro: {
    background: "rgba(255,255,255,0.24)",
    color: "#FFF"
  },
  iconeDoContador: {
    fontSize: 13
  },
  corpoDaColuna: {
    flex: 1,
    overflowY: "auto",
    padding: theme.spacing(1)
  },
  colunaVazia: {
    padding: theme.spacing(2, 1),
    textAlign: "center",
    fontSize: "0.75rem",
    color: theme.palette.tintaFraca
  },
  busca: {
    minWidth: 240
  },
  legenda: {
    display: "flex",
    alignItems: "center",
    gap: theme.spacing(2),
    padding: theme.spacing(0, 0.5, 1, 0.5),
    fontSize: "0.75rem",
    color: theme.palette.tintaFraca
  },
  amostraDeCor: {
    display: "inline-block",
    width: 10,
    height: 10,
    borderRadius: 2,
    marginRight: 6,
    verticalAlign: "middle"
  },
  // As mesmas cores do fio esquerdo do card. Repetir o hex aqui faria a
  // legenda e o card discordarem no dia em que um dos dois mudasse.
  amostraAberta: { background: green[600] },
  amostraAcabando: { background: theme.palette.warning.main },
  amostraFechada: { background: theme.palette.error.main }
}));

/**
 * Normaliza para comparar busca: minusculas e sem acento.
 *
 * A faixa dos diacriticos e comparada por CODIGO, e nao escrita dentro de uma
 * classe de caracteres: os combinantes U+0300..U+036F sao invisiveis no
 * editor e nao sobrevivem a um copiar-e-colar nem a uma normalizacao do
 * arquivo — e um deles faltando faria a busca falhar so nas letras acentuadas,
 * calada.
 */
const PRIMEIRO_DIACRITICO = 0x0300;
const ULTIMO_DIACRITICO = 0x036f;

const semAcento = texto =>
  Array.from(String(texto || "").toLowerCase().normalize("NFD"))
    .filter(caractere => {
      const codigo = caractere.codePointAt(0);
      return codigo < PRIMEIRO_DIACRITICO || codigo > ULTIMO_DIACRITICO;
    })
    .join("");

const ColunaDoPainel = ({ coluna, termo, agora, onAbrir }) => {
  const classes = useStyles();
  const [montados, setMontados] = useState(CARDS_POR_PAGINA);

  const tickets = useMemo(() => {
    if (!termo) return coluna.tickets;
    const alvo = semAcento(termo);
    return coluna.tickets.filter(
      t =>
        semAcento(t.contact?.name).includes(alvo) ||
        String(t.contact?.number || "").includes(termo.replace(/\D/g, ""))
    );
  }, [coluna.tickets, termo]);

  /*
   * A busca reinicia a paginação da coluna. Sem isto, procurar um nome depois
   * de ter rolado até o card 200 deixaria a coluna montando 200 resultados de
   * uma vez — e, no caminho inverso, um resultado só com a coluna ainda
   * "aberta" no 200.
   */
  useEffect(() => {
    setMontados(CARDS_POR_PAGINA);
  }, [termo]);

  const aoRolar = useCallback(
    evento => {
      const { scrollTop, scrollHeight, clientHeight } = evento.currentTarget;
      if (scrollHeight - scrollTop - clientHeight > MARGEM_DE_ROLAGEM) return;
      setMontados(atual =>
        atual >= tickets.length ? atual : atual + CARDS_POR_PAGINA
      );
    },
    [tickets.length]
  );

  const visiveis = tickets.slice(0, montados);
  const buscando = !!termo;
  const ehFilaPendente = coluna.tipo === "pending";

  let classeDoContador = "";
  if (ehFilaPendente) classeDoContador = classes.contadorClaro;
  else if (coluna.total > 0) classeDoContador = classes.contadorCheio;

  return (
    <section className={classes.coluna} aria-label={coluna.nome}>
      <header
        className={`${classes.cabecalhoDaColuna} ${
          ehFilaPendente ? classes.cabecalhoPendentes : ""
        }`}
      >
        {coluna.tipo === "usuario" ? (
          <UserAvatar
            user={{
              id: coluna.id,
              name: coluna.nome,
              profilePicUrl: coluna.profilePicUrl
            }}
            size={28}
          />
        ) : null}

        <span
          className={`${classes.nomeDaColuna} ${
            ehFilaPendente ? classes.nomeDaColunaClara : ""
          }`}
          title={coluna.nome}
        >
          {coluna.nome}
        </span>

        {coluna.online && (
          <Tooltip title="Com o painel aberto agora">
            <span className={classes.pontoOnline} />
          </Tooltip>
        )}

        {/* O contador é o TOTAL da coluna, não o que foi montado nem o que a
            busca deixou passar: um número que encolhe ao rolar ou ao digitar
            deixaria de responder "quanto trabalho está aqui". */}
        <span className={`${classes.contador} ${classeDoContador}`}>
          <ForumOutlinedIcon className={classes.iconeDoContador} />
          {coluna.total > 999 ? "999+" : coluna.total}
        </span>
      </header>

      <div className={classes.corpoDaColuna} onScroll={aoRolar}>
        {visiveis.map(ticket => (
          <PainelTicketCard
            key={ticket.id}
            ticket={ticket}
            agora={agora}
            onAbrir={onAbrir}
          />
        ))}

        {tickets.length === 0 && (
          <div className={classes.colunaVazia}>
            {buscando ? "Nenhum resultado nesta coluna" : "Sem atendimentos"}
          </div>
        )}
      </div>
    </section>
  );
};

const Painel = () => {
  const classes = useStyles();
  const history = useHistory();
  const socketManager = useContext(SocketContext);

  const [colunas, setColunas] = useState([]);
  const [total, setTotal] = useState(0);
  const [carregando, setCarregando] = useState(true);
  const [termo, setTermo] = useState("");

  /*
   * O instante que decide a COR do fio de cada card. Anda de minuto em minuto,
   * não de segundo em segundo: o fio muda no máximo duas vezes na vida de um
   * card, e recalculá-lo a cada segundo obrigaria o quadro inteiro a
   * re-renderizar junto. A contagem regressiva, essa sim de 1 em 1 segundo,
   * vem do `TiqueDoPainelProvider` e só alcança o `<span>` dela.
   */
  const [agora, setAgora] = useState(() => Date.now());

  const ultimaLeituraRef = useRef(0);
  const recargaAgendadaRef = useRef(null);
  const montadoRef = useRef(true);

  const carregar = useCallback(async () => {
    ultimaLeituraRef.current = Date.now();
    try {
      const { data } = await api.get("/tickets/painel");
      if (!montadoRef.current) return;
      setColunas(data.colunas || []);
      setTotal(data.total || 0);
    } catch (err) {
      // Falha não apaga o que está na tela: uma instabilidade trocaria um
      // painel possivelmente desatualizado por um vazio, que se lê como
      // travamento. Mesma decisão do cache do Kanban.
      toastError(err);
    } finally {
      if (montadoRef.current) setCarregando(false);
    }
  }, []);

  /**
   * Recarrega respeitando o piso entre leituras: chamadas seguidas viram uma
   * só, no fim da janela.
   */
  const agendarRecarga = useCallback(() => {
    if (recargaAgendadaRef.current) return;

    const desdeAUltima = Date.now() - ultimaLeituraRef.current;
    const espera = Math.max(0, INTERVALO_MINIMO_MS - desdeAUltima);

    recargaAgendadaRef.current = setTimeout(() => {
      recargaAgendadaRef.current = null;
      if (montadoRef.current) carregar();
    }, espera);
  }, [carregar]);

  useEffect(() => {
    montadoRef.current = true;
    carregar();
    return () => {
      montadoRef.current = false;
      if (recargaAgendadaRef.current) clearTimeout(recargaAgendadaRef.current);
    };
  }, [carregar]);

  // O relógio grosso, que decide a cor do fio dos cards.
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);

  // Rede de segurança: mesmo que nenhum evento chegue, o painel não envelhece.
  useEffect(() => {
    const t = setInterval(() => agendarRecarga(), RECARGA_PERIODICA_MS);
    return () => clearInterval(t);
  }, [agendarRecarga]);

  useEffect(() => {
    const companyId = localStorage.getItem("companyId");
    const socket = socketManager.getSocket(companyId);

    /*
     * Recarga, e não remendo local do estado. O painel agrupa por dono e por
     * status — as duas coisas que esses eventos mudam —, então aplicar o
     * payload à mão significaria reimplementar aqui a repartição que o
     * servidor já faz. Uma segunda implementação divergiria justamente nos
     * casos de borda (o pendente com `userId`, o dono de outra empresa), e a
     * divergência apareceria como "o painel mostra o card na coluna errada".
     */
    const aoMudarTicket = () => agendarRecarga();
    const aoChegarMensagem = () => agendarRecarga();

    socket.on(`company-${companyId}-ticket`, aoMudarTicket);
    socket.on(`company-${companyId}-appMessage`, aoChegarMensagem);

    return () => {
      socket.off(`company-${companyId}-ticket`, aoMudarTicket);
      socket.off(`company-${companyId}-appMessage`, aoChegarMensagem);
    };
  }, [socketManager, agendarRecarga]);

  const abrirConversa = useCallback(
    ticket => {
      // A rota da conversa é por uuid; o id numérico levaria a uma tela que
      // não acha o atendimento.
      history.push(`/tickets/${ticket.uuid}`);
    },
    [history]
  );

  if (carregando && colunas.length === 0) return <ContentLoading />;

  const pessoas = colunas.filter(c => c.tipo === "usuario").length;

  const resumo =
    `${total} atendimento${total === 1 ? "" : "s"} em andamento` +
    ` · ${pessoas} atendente${pessoas === 1 ? "" : "s"}`;

  return (
    <TiqueDoPainelProvider>
      <div className={classes.raiz}>
        <MainHeader>
          <Title subtitle={resumo}>Ao vivo</Title>

          <MainHeaderButtonsWrapper>
            <TextField
              className={classes.busca}
              placeholder="Buscar contato"
              variant="outlined"
              size="small"
              value={termo}
              onChange={e => setTermo(e.target.value)}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" color="disabled" />
                  </InputAdornment>
                )
              }}
            />
            <Tooltip title="Atualizar agora">
              <IconButton
                size="small"
                aria-label="Atualizar o painel"
                onClick={() => carregar()}
              >
                <RefreshOutlinedIcon />
              </IconButton>
            </Tooltip>
          </MainHeaderButtonsWrapper>
        </MainHeader>

        {/* A legenda não é enfeite: sem ela o fio colorido do card é uma cor
            que ninguém sabe ler, e a janela de 24h é a causa mais comum de
            mensagem que não sai. */}
        <div className={classes.legenda}>
          <span>
            <span
              className={`${classes.amostraDeCor} ${classes.amostraAberta}`}
            />
            Janela de 24h aberta
          </span>
          <span>
            <span
              className={`${classes.amostraDeCor} ${classes.amostraAcabando}`}
            />
            Menos de 6h
          </span>
          <span>
            <span
              className={`${classes.amostraDeCor} ${classes.amostraFechada}`}
            />
            Fora da janela — só template
          </span>
        </div>

        <div className={classes.quadro}>
          {colunas.map(coluna => (
            <ColunaDoPainel
              key={`${coluna.tipo}-${coluna.id ?? "fixa"}`}
              coluna={coluna}
              termo={termo}
              agora={agora}
              onAbrir={abrirConversa}
            />
          ))}
        </div>
      </div>
    </TiqueDoPainelProvider>
  );
};

export default Painel;
